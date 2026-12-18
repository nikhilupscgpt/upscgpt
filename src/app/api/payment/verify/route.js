import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import {
  getMonetisationConfig,
  computeValidUntilForPlan,
  incrementCouponUsage,
} from '@/lib/monetisation';
import { sendEmail, getPaymentConfirmationEmailHtml } from '@/lib/comms';
import { getRazorpay } from '@/lib/razorpay';

export async function POST(request) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || !session.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = await request.json();

    if (!razorpay_order_id || !razorpay_payment_id) {
      return NextResponse.json({ error: 'Missing payment verification parameters.' }, { status: 400 });
    }

    // Strict security check: Simulator bypass is NEVER allowed in production or for non-admin users
    const isAdminDevSimulator =
      process.env.NODE_ENV === 'development' &&
      process.env.ALLOW_PAYMENT_SIMULATOR === 'true' &&
      session.user.role === 'ADMIN' &&
      razorpay_order_id.startsWith('mock_order_');

    let isSignatureValid = false;
    if (isAdminDevSimulator) {
      isSignatureValid = true;
    } else {
      const secret = process.env.RAZORPAY_KEY_SECRET;
      if (!secret || !razorpay_signature) {
        return NextResponse.json({ error: 'Payment verification is not configured.' }, { status: 500 });
      }
      const payload = `${razorpay_order_id}|${razorpay_payment_id}`;
      const expectedSign = crypto.createHmac('sha256', secret).update(payload).digest('hex');

      const sigBuf = Buffer.from(String(razorpay_signature), 'utf8');
      const expBuf = Buffer.from(String(expectedSign), 'utf8');
      isSignatureValid = sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
    }

    if (!isSignatureValid) {
      console.warn(`[Payment Verify] Invalid signature for user ${session.user.id}`);
      return NextResponse.json({ error: 'Invalid payment signature' }, { status: 400 });
    }

    // 1. Idempotency check
    const existingPayment = await prisma.paymentLog.findUnique({
      where: { razorpayId: razorpay_payment_id },
    });

    if (existingPayment) {
      const currentUser = await prisma.user.findUnique({ where: { id: session.user.id } });
      return NextResponse.json({
        success: true,
        message: 'Payment already verified.',
        validUntil: currentUser?.validUntil ? currentUser.validUntil.toISOString() : null,
        user: currentUser ? { tier: currentUser.tier, validUntil: currentUser.validUntil } : null,
      });
    }

    // 2. Lookup server-side order quote created during /api/payment/order
    const orderLog = await prisma.actionLog.findFirst({
      where: {
        action: 'PAYMENT_ORDER_CREATED',
        entityId: razorpay_order_id,
      },
      orderBy: { createdAt: 'desc' },
    });

    let orderMeta = null;
    if (orderLog?.message) {
      try {
        orderMeta = JSON.parse(orderLog.message);
      } catch {
        orderMeta = null;
      }
    }

    // The order must have been created by our server for this user — no defaults.
    if (!orderLog || !orderMeta) {
      console.warn(`[Payment Verify] No order log for ${razorpay_order_id} (user ${session.user.id})`);
      return NextResponse.json({ error: 'Unknown payment order.' }, { status: 400 });
    }

    const orderOwnerId = orderLog.userId || orderMeta.userId;
    if (!orderOwnerId || orderOwnerId !== session.user.id || (orderMeta.userId && orderMeta.userId !== orderOwnerId)) {
      return NextResponse.json({ error: 'Order does not belong to current user.' }, { status: 403 });
    }

    if (orderMeta.isMock && !isAdminDevSimulator) {
      return NextResponse.json({ error: 'Invalid payment order.' }, { status: 400 });
    }

    const amountPaise = Number(orderMeta.amountPaise);
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      console.error(`[Payment Verify] Order ${razorpay_order_id} has invalid recorded amount`);
      return NextResponse.json({ error: 'Invalid payment order.' }, { status: 400 });
    }

    // Defence in depth: confirm the actual payment with Razorpay (amount, currency, order, status).
    if (!isAdminDevSimulator) {
      let payment = null;
      try {
        payment = await getRazorpay().payments.fetch(razorpay_payment_id);
      } catch (fetchErr) {
        // The signature already binds this payment to our server-created order (whose amount we set),
        // so a transient Razorpay API error must not strand a paying user.
        console.warn('[Payment Verify] Could not fetch payment from Razorpay; relying on signature:', fetchErr?.message);
      }
      if (payment) {
        const paidAmount = Number(payment.amount);
        const currency = String(payment.currency || '').toUpperCase();
        const statusOk = payment.status === 'captured' || payment.status === 'authorized';
        if (
          paidAmount !== amountPaise ||
          currency !== 'INR' ||
          payment.order_id !== razorpay_order_id ||
          !statusOk
        ) {
          console.warn('[Payment Verify] Payment mismatch', {
            orderId: razorpay_order_id,
            paymentId: razorpay_payment_id,
            expected: amountPaise,
            paidAmount,
            currency,
            status: payment.status,
          });
          return NextResponse.json({ error: 'Payment details do not match the order.' }, { status: 400 });
        }
      }
    }

    const config = await getMonetisationConfig();
    const planCode = orderMeta.planCode;
    const plan =
      config.plans.find((p) => p.code === planCode) ||
      config.plans[0] || {
        code: 'PRELIMS_PASS_2027',
        name: 'Prelims Pass 2027',
        validityMode: 'FIXED_DATE',
        validUntilDate: '2027-06-30T23:59:59.000Z',
        durationDays: 240,
      };

    const couponCode = orderMeta?.couponCode || null;

    const currentUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { validUntil: true },
    });

    const newValidUntil = computeValidUntilForPlan(plan, currentUser?.validUntil);

    // 3. Atomic upgrade + payment log + audit trail
    const [updatedUser] = await prisma.$transaction([
      prisma.user.update({
        where: { id: session.user.id },
        data: {
          tier: 'PRO',
          validUntil: newValidUntil,
        },
      }),
      prisma.paymentLog.create({
        data: {
          userId: session.user.id,
          razorpayId: razorpay_payment_id,
          amount: amountPaise,
          currency: 'INR',
          status: 'COMPLETED',
        },
      }),
      prisma.actionLog.create({
        data: {
          userId: session.user.id,
          action: 'USER_UPGRADED',
          entityType: 'PLAN',
          entityId: plan.code,
          status: 'SUCCESS',
          message: JSON.stringify({
            planCode: plan.code,
            planName: plan.name,
            orderId: razorpay_order_id,
            paymentId: razorpay_payment_id,
            amountPaise,
            couponCode,
            validUntil: newValidUntil.toISOString(),
          }),
        },
      }),
    ]);

    if (couponCode) {
      await incrementCouponUsage(couponCode);
    }

    // Dispatch payment confirmation email
    if (updatedUser?.email) {
      const formattedDate = newValidUntil.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
      sendEmail({
        to: updatedUser.email,
        subject: `Payment Confirmed: Your ${plan.name} is Active`,
        text: `Hi ${updatedUser.name || 'Aspirant'},\n\nYour payment for ${plan.name} has been verified successfully.\nYour PRO access is now active until ${formattedDate}.\n\nThank you for choosing UPSCGPT!\nhttps://www.upscgpt.in`,
        html: getPaymentConfirmationEmailHtml({
          recipientName: updatedUser.name || 'Aspirant',
          planName: plan.name,
          validUntilLabel: formattedDate,
          amountPaise,
          paymentId: razorpay_payment_id,
        }),
      }).catch((err) => console.error('[Payment] Confirmation email dispatch error:', err));
    }

    return NextResponse.json({
      success: true,
      message: `${plan.name} activated! Valid until ${newValidUntil.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })}.`,
      planCode: plan.code,
      validUntil: newValidUntil.toISOString(),
      user: updatedUser ? { tier: updatedUser.tier, validUntil: updatedUser.validUntil } : null,
    });
  } catch (error) {
    // P2002 = PaymentLog.razorpayId unique violation: the webhook processed this payment concurrently.
    if (error?.code === 'P2002') {
      return NextResponse.json({ success: true, message: 'Payment already verified.' });
    }
    console.error('[Payment Verify Error]:', error);
    return NextResponse.json(
      { error: error.message || 'Error verifying payment' },
      { status: 500 }
    );
  }
}
