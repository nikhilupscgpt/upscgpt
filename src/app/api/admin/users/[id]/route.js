import { NextResponse } from 'next/server'
import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import bcrypt from "bcryptjs"
import prisma from "@/lib/prisma";

async function checkAdmin() {
  const session = await getServerSession(authOptions)
  return session?.user?.role === 'ADMIN'
}

import { adminUserSchema } from "@/lib/validations"
import { sendProPassActivatedEmail } from "@/lib/comms"

export async function PATCH(req, { params }) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { id } = await params
    const body = await req.json()
    
    // Partial validation for PATCH
    const validation = adminUserSchema.partial().safeParse(body)
    
    if (!validation.success) {
      const flat = validation.error.flatten().fieldErrors;
      const firstMsg = Object.values(flat).flat()[0] || 'Invalid input fields';
      return NextResponse.json({ error: firstMsg, details: flat }, { status: 400 })
    }

    const updateData = { ...validation.data }
    
    if (updateData.password) {
      updateData.password = await bcrypt.hash(updateData.password, 12)
    } else {
      delete updateData.password
    }
    
    const existingUser = await prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true, tier: true, validUntil: true },
    })

    const user = await prisma.user.update({
      where: { id },
      data: updateData
    })

    const upgradedToPro = user.tier === 'PRO' && existingUser?.tier !== 'PRO';
    const extendedWhilePro =
      user.tier === 'PRO' &&
      updateData.validUntil !== undefined &&
      String(existingUser?.validUntil || '') !== String(user.validUntil || '');

    if ((upgradedToPro || extendedWhilePro) && user.email) {
      await sendProPassActivatedEmail({
        user,
        planName: 'UPSCGPT PRO Pass',
        validUntil: user.validUntil,
      }).catch((err) => console.warn('[Admin User PATCH] PRO email failed:', err?.message));
    }

    // Audit the action (non-blocking)
    try {
      if (session?.user?.id) {
        const { writeAuditLog } = await import('@/lib/security/guards');
        await writeAuditLog({
          actorId: session.user.id,
          action: updateData.tier === 'PRO' ? 'ADMIN_PASS_GRANTED' : 'USER_UPDATED',
          entity: 'User',
          entityId: user.id,
          before: existingUser,
          after: { id: user.id, email: user.email, role: user.role, tier: user.tier, validUntil: user.validUntil },
          ip: req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for') || null,
        });
        await prisma.actionLog.create({
          data: {
            action: 'USER_MOD',
            message: `Updated user: ${user.email || user.username} (ID: ${user.id})`,
            userId: session.user.id
          }
        })
      }
    } catch (logErr) {
      console.warn('ActionLog skipped:', logErr?.message)
    }

    return NextResponse.json(user)
  } catch (error) {
    console.error("User update failed:", error)
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 })
  }
}

export async function DELETE(req, { params }) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { id } = await params
    const user = await prisma.user.delete({ where: { id } })
    
    // Audit the action (non-blocking)
    try {
      if (session?.user?.id) {
        await prisma.actionLog.create({
          data: {
            action: 'USER_MOD',
            message: `Deleted user: ${user.email || user.username} (ID: ${user.id})`,
            userId: session.user.id
          }
        })
      }
    } catch (logErr) {
      console.warn('ActionLog skipped:', logErr?.message)
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("User deletion failed:", error)
    return NextResponse.json({ error: "Failed to delete user" }, { status: 500 })
  }
}
