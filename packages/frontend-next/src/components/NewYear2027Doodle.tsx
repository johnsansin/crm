'use client'

const panels = [
  {
    sky: ['#0b1a3a', '#1a3a6b', '#5b8fd8', '#f6b26b'],
    ground: '#1a2a4a',
    dawnGround: '#3d6b8f',
    accent: '#f7c96a',
    landscape: (
      <>
        <ellipse cx="30" cy="78" rx="55" ry="18" fill="currentColor" opacity="0.35" />
        <path d="M0 100 L0 72 L18 58 L35 68 L55 52 L75 64 L100 56 L100 100 Z" fill="currentColor" />
        <path d="M55 52 L62 44 L68 52" fill="none" stroke="#f7d98a" strokeWidth="1.2" opacity="0.7" />
      </>
    ),
  },
  {
    sky: ['#0d1f2d', '#1f4a3a', '#7ec8a0', '#ffd89a'],
    ground: '#1e3a2a',
    dawnGround: '#6a9a5a',
    accent: '#ffe08a',
    landscape: (
      <>
        <path d="M0 100 L0 74 Q20 60 40 72 Q60 50 80 66 Q92 58 100 62 L100 100 Z" fill="currentColor" />
        <ellipse cx="75" cy="62" rx="10" ry="14" fill="currentColor" opacity="0.7" />
        <ellipse cx="75" cy="55" rx="7" ry="10" fill="currentColor" opacity="0.5" />
        <rect x="73.5" y="68" width="3" height="10" rx="1" fill="currentColor" opacity="0.6" />
      </>
    ),
  },
  {
    sky: ['#1a1208', '#5a3010', '#e8924a', '#ffd59a'],
    ground: '#2a1a10',
    dawnGround: '#d4a35a',
    accent: '#fff0b8',
    landscape: (
      <>
        <path d="M0 100 L0 78 Q15 74 30 80 Q50 68 70 76 Q88 70 100 74 L100 100 Z" fill="currentColor" />
        <path d="M20 80 L28 62 L36 80" fill="currentColor" opacity="0.8" />
        <path d="M72 76 L80 58 L88 76" fill="currentColor" opacity="0.7" />
      </>
    ),
  },
  {
    sky: ['#101828', '#2a4a3a', '#8ccfb0', '#ffe6a8'],
    ground: '#1a2e1a',
    dawnGround: '#7ab06a',
    accent: '#fff3c0',
    landscape: (
      <>
        <path d="M0 100 L0 76 Q25 70 50 78 Q75 66 100 74 L100 100 Z" fill="currentColor" />
        <path d="M10 86 Q30 82 50 86 Q70 82 90 86" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.4" />
        <path d="M5 92 Q30 88 55 92 Q80 88 100 92" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.3" />
      </>
    ),
  },
  {
    sky: ['#141828', '#3a4a6a', '#f0a060', '#ffd0a0'],
    ground: '#2a2e3a',
    dawnGround: '#9a8a9a',
    accent: '#ffe8b0',
    landscape: (
      <>
        <path d="M0 100 L0 70 L20 55 L40 72 L60 40 L80 62 L100 50 L100 100 Z" fill="currentColor" />
        <path d="M60 40 L66 50 L54 50 Z" fill="#fff5e0" opacity="0.7" />
        <path d="M20 55 L25 62 L15 62 Z" fill="#fff5e0" opacity="0.4" />
      </>
    ),
  },
  {
    sky: ['#0c1830', '#2a4a7a', '#8ab8e8', '#ffdca8'],
    ground: '#1a2840',
    dawnGround: '#7aaad0',
    accent: '#fff2c8',
    landscape: (
      <>
        <path d="M0 100 L0 78 L15 68 L30 76 L50 62 L70 74 L85 66 L100 72 L100 100 Z" fill="currentColor" />
        <ellipse cx="50" cy="90" rx="45" ry="8" fill="#9fd0ff" opacity="0.25" />
        <path d="M20 88 Q35 85 50 88 Q65 85 80 88" fill="none" stroke="#cfeaff" strokeWidth="0.8" opacity="0.5" />
      </>
    ),
  },
]

export function NewYear2027Doodle({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`relative w-full overflow-hidden rounded-2xl border border-amber-200/60 dark:border-amber-400/20 shadow-lg ${compact ? '' : 'shadow-amber-200/40 dark:shadow-amber-900/20'}`} aria-label="New Year 2027 celebration inspired by the first sunrise of the year">
      <div className={`grid grid-cols-6 ${compact ? 'h-28 sm:h-32' : 'h-40 sm:h-52 md:h-60'}`}>
        {panels.map((p, i) => (
          <div key={i} className="relative overflow-hidden">
            <div
              className="absolute inset-0"
              style={{ background: `linear-gradient(to bottom, ${p.sky[0]} 0%, ${p.sky[1]} 35%, ${p.sky[2]} 70%, ${p.sky[3]} 100%)` }}
            />
            <div
              className="absolute inset-0 ny27-dawn"
              style={{
                background: `linear-gradient(to bottom, #4a8fd8 0%, #8ec8f8 28%, #ffd89a 68%, #fff2c8 100%)`,
                animationDelay: `${i * 0.45}s`,
              }}
            />
            <div className="absolute bottom-0 left-0 right-0 h-[38%]">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" style={{ color: p.dawnGround }}>
                <g className="ny27-ground-night" style={{ color: p.ground, animationDelay: `${i * 0.45}s` }}>{p.landscape}</g>
              </svg>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full ny27-ground-day" style={{ color: p.dawnGround, animationDelay: `${i * 0.45}s` }}>
                {p.landscape}
              </svg>
            </div>
            <div
              className="ny27-sun absolute rounded-full"
              style={{
                width: compact ? 10 : 16,
                height: compact ? 10 : 16,
                left: '50%',
                bottom: '28%',
                marginLeft: compact ? -5 : -8,
                background: 'radial-gradient(circle at 35% 35%, #fffbe8, #ffd36a 60%, #ff9a3c)',
                boxShadow: '0 0 18px 8px rgba(255,200,90,0.55)',
                animationDelay: `${i * 0.45}s`,
              }}
            />
            <div className="absolute inset-x-0 top-0 h-full pointer-events-none" style={{ background: 'linear-gradient(to right, rgba(0,0,0,0.10), transparent 20%, transparent 80%, rgba(0,0,0,0.10))' }} />
          </div>
        ))}
      </div>

      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <div className="ny27-title text-center px-4">
          <p className={`font-semibold tracking-[0.28em] uppercase text-white/90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.55)] ${compact ? 'text-[9px] sm:text-[11px] mb-1' : 'text-[10px] sm:text-xs md:text-sm mb-2'}`}>
            Welcome to a bright new year
          </p>
          <div className="flex items-center justify-center gap-2 sm:gap-3">
            {'2027'.split('').map((ch, idx) => (
              <span
                key={idx}
                className={`ny27-digit font-black tabular-nums text-white ${compact ? 'text-3xl sm:text-4xl' : 'text-5xl sm:text-6xl md:text-7xl'}`}
                style={{
                  animationDelay: `${0.2 + idx * 0.12}s`,
                  textShadow: '0 4px 18px rgba(0,0,0,0.35), 0 0 40px rgba(255,210,120,0.35)',
                  WebkitTextStroke: compact ? '0.5px rgba(255,240,200,0.5)' : '1px rgba(255,240,200,0.55)',
                }}
              >
                {ch}
              </span>
            ))}
          </div>
          <p className={`mt-2 font-medium text-amber-50/95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)] ${compact ? 'text-[10px] sm:text-xs' : 'text-xs sm:text-sm md:text-base'}`}>
            New beginnings, brighter connections, bigger growth.
          </p>
        </div>
      </div>

      <div className="absolute bottom-2 right-3 text-[9px] sm:text-[10px] text-white/70 drop-shadow">
        Inspired by the first sunrise of 2027
      </div>
    </div>
  )
}
