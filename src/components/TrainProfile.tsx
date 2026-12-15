export function TrainProfile() {
  return (
    <svg className="rc-intro-train" viewBox="0 0 1190 146" aria-hidden="true">
      <defs>
        <linearGradient id="coach-shell" x2="0" y2="1">
          <stop stopColor="#e6ebf1" />
          <stop offset=".43" stopColor="#fbfcfd" />
          <stop offset="1" stopColor="#b2bfce" />
        </linearGradient>
        <linearGradient id="rail-glass" x2="0" y2="1">
          <stop stopColor="#334c64" />
          <stop offset="1" stopColor="#121d29" />
        </linearGradient>
        <pattern id="rail-grille" width="4" height="3" patternUnits="userSpaceOnUse">
          <path d="M0 1h4" stroke="#526479" strokeWidth=".8" />
        </pattern>
        <g id="rail-bogie">
          <path d="M0 103h47l5 10-6 9H5l-7-9z" fill="#343d48" />
          {[9, 39].map((x) => (
            <g key={x}>
              <circle cx={x} cy="119" r="12" fill="#202833" />
              <circle cx={x} cy="119" r="8" fill="#647185" stroke="#b4becb" />
              <circle cx={x} cy="119" r="3.5" fill="#313c4a" />
            </g>
          ))}
          <path d="M3 109h43l-4 7H7z" fill="#485463" />
          <path d="M17 108v7m6-7v7m6-7v7" stroke="#a0acba" />
        </g>
        <g id="rail-coach">
          <path d="M17 42Q18 32 37 31h273q19 1 22 11l5 12v47H12V54z" fill="url(#coach-shell)" stroke="#7a899a" />
          <path d="M13 54h323v28H13z" fill="#2353a3" />
          <path d="M13 83h323v3H13z" fill="#24477c" />
          <path d="M21 96h307v7H21z" fill="#455262" />
          <path d="M122 102h104v12H122z" fill="#4f5c6b" />
          <path d="M41 35h255m-249 4h242" stroke="#a2adba" />
          {[62, 94, 126, 158, 190, 222, 254].map((x) => (
            <g key={x}>
              <rect x={x} y="59" width="24" height="17" rx="2" fill="url(#rail-glass)" stroke="#b6c8e2" />
              <path d={`M${x + 2} 64h20m-20 5h20`} stroke="#9fb2c7" strokeWidth=".75" />
            </g>
          ))}
          {[23, 294].map((x) => (
            <g key={x}>
              <rect x={x} y="48" width="29" height="49" rx="2" fill="#cbd5e1" stroke="#7b899a" />
              <rect x={x + 7} y="54" width="15" height="20" rx="2" fill="url(#rail-glass)" />
              <path d={`M${x + 2} 98h25m-25 3h25`} stroke="#adb8c6" />
            </g>
          ))}
          <use href="#rail-bogie" x="54" />
          <use href="#rail-bogie" x="244" />
          <path d="M0 96h12m325 0h14" stroke="#253344" strokeWidth="5" />
        </g>
      </defs>
      <use href="#rail-coach" x="0" />
      <use href="#rail-coach" x="350" />
      <use href="#rail-coach" x="700" />
      <g transform="translate(1049 0)">
        <path d="M3 45q7-12 20-13h55q22 0 35 15l23 30q7 9 2 18l-7 8H3z" fill="url(#coach-shell)" stroke="#697789" />
        <path d="M4 58h72q18 0 32 10l29 17q3 4 0 10l-36-16q-12-5-28-5H4z" fill="#204c9c" />
        <path d="M78 40q20 1 30 13l12 15-23-10-18-3z" fill="url(#rail-glass)" />
        <rect x="51" y="42" width="20" height="14" rx="2" fill="url(#rail-glass)" />
        <path d="M17 47h21v40H17z" fill="none" stroke="#9ca9b9" />
        <path d="M22 52h11v13H22z" fill="url(#rail-glass)" />
        <path d="M3 98h131l-6 8H3z" fill="#343f4c" />
        <path d="M126 78l7 5" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
        <use href="#rail-bogie" x="10" />
        <use href="#rail-bogie" x="76" />
      </g>
    </svg>
  )
}
