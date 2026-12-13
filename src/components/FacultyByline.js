import Link from 'next/link';

export default function FacultyByline({
  action = 'Reviewed by',
  compact = false,
  className = '',
  style = {},
}) {
  return (
    <div
      className={`upsc-faculty-byline ${className}`.trim()}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '6px 10px',
        fontSize: compact ? '12.5px' : '13px',
        lineHeight: 1.5,
        color: 'var(--text-secondary, #64748b)',
        padding: compact ? '6px 0' : '8px 12px',
        borderRadius: compact ? 0 : '10px',
        background: compact ? 'transparent' : 'var(--bg-secondary, rgba(148, 163, 184, 0.08))',
        border: compact ? 'none' : '1px solid var(--border-color, rgba(148, 163, 184, 0.22))',
        ...style,
      }}
    >
      <span>
        {action}{' '}
        <Link
          href="/about"
          style={{
            color: 'var(--text-primary, inherit)',
            fontWeight: 700,
            textDecoration: 'none',
          }}
        >
          Nikhil Wandhe
        </Link>{' '}
        <span>| Founder &amp; Academic Lead, Faculty for UPSC</span>
      </span>
      <span aria-hidden="true" style={{ opacity: 0.5 }}>
        &middot;
      </span>
      <Link
        href="/about"
        style={{
          color: 'var(--accent-primary, #2563eb)',
          fontWeight: 600,
          textDecoration: 'underline',
          textUnderlineOffset: '3px',
        }}
      >
        Methodology &amp; Credentials
      </Link>
    </div>
  );
}
