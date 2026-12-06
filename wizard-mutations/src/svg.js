function getMutationBySlot(mutations, slot) {
  return mutations.find((m) => m.slot === slot) || null;
}

function renderAuraLayer(auraMutation) {
  if (!auraMutation) return '';
  switch (auraMutation.svgKey) {
    case 'rooster_wings':
      return `
        <g class="mut-aura mut-rooster">
          <path d="M70 112 C28 85, 16 112, 34 134 C20 140, 28 158, 52 152 C42 165, 58 172, 74 150 Z" fill="#e63946" stroke="#22181c" stroke-width="2.5"/>
          <path d="M64 120 C38 106, 30 122, 44 136 C36 142, 46 154, 62 146 Z" fill="#ffb703"/>
          <path d="M64 128 C48 122, 44 132, 54 140 Z" fill="#2a9d8f"/>
          <path d="M150 112 C192 85, 204 112, 186 134 C200 140, 192 158, 168 152 C178 165, 162 172, 146 150 Z" fill="#e63946" stroke="#22181c" stroke-width="2.5"/>
          <path d="M156 120 C182 106, 190 122, 176 136 C184 142, 174 154, 158 146 Z" fill="#ffb703"/>
          <path d="M156 128 C172 122, 176 132, 166 140 Z" fill="#2a9d8f"/>
        </g>`;
    case 'disco_cape':
      return `
        <g class="mut-aura mut-cape">
          <path d="M68 104 L42 184 L110 174 L178 184 L152 104 Z" fill="#f3d98b" stroke="#8a6510" stroke-width="2.5"/>
          <ellipse cx="58" cy="148" rx="6" ry="9" fill="#ffffff" stroke="#b08922" stroke-width="1.5"/>
          <ellipse cx="162" cy="148" rx="6" ry="9" fill="#ffffff" stroke="#b08922" stroke-width="1.5"/>
          <ellipse cx="78" cy="166" rx="5" ry="8" fill="#d9ecff" stroke="#b08922" stroke-width="1.5"/>
          <ellipse cx="142" cy="166" rx="5" ry="8" fill="#d9ecff" stroke="#b08922" stroke-width="1.5"/>
          <ellipse cx="110" cy="164" rx="6" ry="8" fill="#ffffff" stroke="#b08922" stroke-width="1.5"/>
        </g>`;
    case 'bouncy_tail':
      return `
        <g class="mut-aura mut-tail">
          <path d="M136 158 C172 162, 196 136, 186 106 C180 90, 198 84, 204 98 C212 122, 192 178, 134 172 Z" fill="#52b788" stroke="#1b4332" stroke-width="2.8"/>
          <polygon points="183,104 196,95 190,113" fill="#ffbe0b" stroke="#1b4332" stroke-width="1.5"/>
          <polygon points="196,125 210,120 198,136" fill="#ffbe0b" stroke="#1b4332" stroke-width="1.5"/>
          <polygon points="181,150 195,156 177,162" fill="#ffbe0b" stroke="#1b4332" stroke-width="1.5"/>
        </g>`;
    default:
      return '';
  }
}

function renderFeetLayer(feetMutation) {
  if (!feetMutation) {
    return `
      <g class="mut-feet">
        <rect x="88" y="165" width="14" height="28" rx="5" fill="#2d3142"/>
        <rect x="118" y="165" width="14" height="28" rx="5" fill="#2d3142"/>
        <ellipse cx="92" cy="195" rx="13" ry="7" fill="#4f3222"/>
        <ellipse cx="128" cy="195" rx="13" ry="7" fill="#4f3222"/>
      </g>`;
  }
  switch (feetMutation.svgKey) {
    case 'frog_legs':
      return `
        <g class="mut-feet mut-frog">
          <path d="M90 164 L74 180 L94 188 L76 198" fill="none" stroke="#38b000" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M130 164 L146 180 L126 188 L144 198" fill="none" stroke="#38b000" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M62 200 Q76 190 90 202 Q76 206 62 200 Z" fill="#70e000" stroke="#1b4332" stroke-width="2"/>
          <path d="M130 202 Q144 190 158 200 Q144 206 130 202 Z" fill="#70e000" stroke="#1b4332" stroke-width="2"/>
        </g>`;
    case 'duck_feet':
      return `
        <g class="mut-feet mut-duck">
          <rect x="89" y="164" width="11" height="24" rx="4" fill="#fb8500"/>
          <rect x="120" y="164" width="11" height="24" rx="4" fill="#fb8500"/>
          <path d="M96 188 L64 198 Q78 210 92 202 Q104 208 106 195 Z" fill="#ffb703" stroke="#b55d00" stroke-width="2.2"/>
          <path d="M124 188 L156 198 Q142 210 128 202 Q116 208 114 195 Z" fill="#ffb703" stroke="#b55d00" stroke-width="2.2"/>
        </g>`;
    case 'rocket_skates':
      return `
        <g class="mut-feet mut-skates">
          <rect x="88" y="164" width="13" height="22" rx="4" fill="#3a86ff"/>
          <rect x="119" y="164" width="13" height="22" rx="4" fill="#3a86ff"/>
          <rect x="75" y="182" width="28" height="14" rx="5" fill="#ff006e" stroke="#22181c" stroke-width="2"/>
          <rect x="117" y="182" width="28" height="14" rx="5" fill="#ff006e" stroke="#22181c" stroke-width="2"/>
          <circle cx="81" cy="200" r="5.5" fill="#ffbe0b" stroke="#22181c" stroke-width="2"/>
          <circle cx="97" cy="200" r="5.5" fill="#ffbe0b" stroke="#22181c" stroke-width="2"/>
          <circle cx="123" cy="200" r="5.5" fill="#ffbe0b" stroke="#22181c" stroke-width="2"/>
          <circle cx="139" cy="200" r="5.5" fill="#ffbe0b" stroke="#22181c" stroke-width="2"/>
          <polygon points="73,188 60,185 64,194" fill="#ff9f1c"/>
          <polygon points="147,188 160,185 156,194" fill="#ff9f1c"/>
        </g>`;
    default:
      return '';
  }
}

function renderHandsLayer(handsMutation) {
  if (!handsMutation) {
    return `
      <g class="mut-hands">
        <path d="M74 114 Q54 128 58 145" fill="none" stroke="#3c4858" stroke-width="11" stroke-linecap="round"/>
        <path d="M146 114 Q166 128 162 145" fill="none" stroke="#3c4858" stroke-width="11" stroke-linecap="round"/>
        <circle cx="58" cy="147" r="7" fill="#f4c7a1" stroke="#3c281e" stroke-width="1.8"/>
        <circle cx="162" cy="147" r="7" fill="#f4c7a1" stroke="#3c281e" stroke-width="1.8"/>
      </g>`;
  }
  switch (handsMutation.svgKey) {
    case 'tentacles':
      return `
        <g class="mut-hands mut-tentacles">
          <path d="M74 114 C48 110, 32 130, 42 152 C48 164, 28 172, 22 158" fill="none" stroke="#8338ec" stroke-width="11" stroke-linecap="round"/>
          <path d="M72 122 C50 132, 46 154, 62 162" fill="none" stroke="#9d4edd" stroke-width="8" stroke-linecap="round"/>
          <path d="M146 114 C172 110, 188 130, 178 152 C172 164, 192 172, 198 158" fill="none" stroke="#8338ec" stroke-width="11" stroke-linecap="round"/>
          <path d="M148 122 C170 132, 174 154, 158 162" fill="none" stroke="#9d4edd" stroke-width="8" stroke-linecap="round"/>
          <circle cx="43" cy="127" r="2.8" fill="#ffbe0b"/>
          <circle cx="38" cy="142" r="2.8" fill="#ffbe0b"/>
          <circle cx="177" cy="127" r="2.8" fill="#ffbe0b"/>
          <circle cx="182" cy="142" r="2.8" fill="#ffbe0b"/>
        </g>`;
    case 'claws':
      return `
        <g class="mut-hands mut-claws">
          <path d="M74 116 L50 130" stroke="#e63946" stroke-width="10" stroke-linecap="round"/>
          <path d="M146 116 L170 130" stroke="#e63946" stroke-width="10" stroke-linecap="round"/>
          <path d="M52 124 C32 110, 18 124, 34 134 C20 144, 36 156, 52 140 Z" fill="#e63946" stroke="#780000" stroke-width="2.4"/>
          <path d="M168 124 C188 110, 202 124, 186 134 C200 144, 184 156, 168 140 Z" fill="#e63946" stroke="#780000" stroke-width="2.4"/>
        </g>`;
    case 'toasters':
      return `
        <g class="mut-hands mut-toasters">
          <path d="M74 116 L54 130" stroke="#adb5bd" stroke-width="10" stroke-linecap="round"/>
          <path d="M146 116 L166 130" stroke="#adb5bd" stroke-width="10" stroke-linecap="round"/>
          <rect x="33" y="116" width="18" height="14" rx="2" fill="#f4a261" stroke="#9c5221" stroke-width="1.8"/>
          <rect x="169" y="116" width="18" height="14" rx="2" fill="#f4a261" stroke="#9c5221" stroke-width="1.8"/>
          <rect x="28" y="126" width="28" height="24" rx="6" fill="#dee2e6" stroke="#495057" stroke-width="2.2"/>
          <rect x="164" y="126" width="28" height="24" rx="6" fill="#dee2e6" stroke="#495057" stroke-width="2.2"/>
          <line x1="36" y1="133" x2="36" y2="143" stroke="#e63946" stroke-width="2"/>
          <line x1="184" y1="133" x2="184" y2="143" stroke="#e63946" stroke-width="2"/>
        </g>`;
    default:
      return '';
  }
}

function renderTorsoLayer(character) {
  const color = character?.themeColor || '#2d6a4f';
  const accent = character?.accentColor || '#f3d98b';
  let extra = '';
  if (character?.id === 'barnaby') {
    extra = `
      <rect x="86" y="102" width="48" height="12" rx="5" fill="${accent}"/>
      <rect x="92" y="112" width="13" height="32" rx="4" fill="${color}" stroke="${accent}" stroke-width="2"/>`;
  } else if (character?.id === 'pickles') {
    extra = `
      <circle cx="96" cy="134" r="3" fill="${accent}"/>
      <circle cx="122" cy="148" r="2.5" fill="${accent}"/>
      <circle cx="110" cy="122" r="2.5" fill="${accent}"/>`;
  } else if (character?.id === 'noodle') {
    extra = `
      <path d="M84 128 L136 128 M82 142 L138 142" stroke="${accent}" stroke-width="3" opacity="0.8"/>`;
  } else if (character?.id === 'gloop') {
    extra = `
      <rect x="105" y="114" width="10" height="48" fill="${accent}"/>
      <circle cx="124" cy="126" r="5" fill="#ffd166" stroke="#222" stroke-width="1.5"/>`;
  }

  return `
    <g class="hero-torso">
      <path d="M76 112 Q110 100 144 112 L150 168 Q110 174 70 168 Z" fill="${color}" stroke="#1d2420" stroke-width="2.5"/>
      ${extra}
    </g>`;
}

function renderHeadAndHairLayer(character, headMutation) {
  const isAccordion = headMutation?.svgKey === 'accordion_neck';
  const headYOffset = isAccordion ? -14 : 0;
  const skinColor = character?.id === 'noodle' ? '#d9c5b2' : '#f7cfb0';

  const neckSvg = isAccordion
    ? `<g class="mut-accordion">
         <rect x="100" y="76" width="20" height="34" rx="4" fill="${skinColor}" stroke="#22181c" stroke-width="2"/>
         <line x1="99" y1="84" x2="121" y2="87" stroke="#b5835a" stroke-width="2.5"/>
         <line x1="99" y1="92" x2="121" y2="95" stroke="#b5835a" stroke-width="2.5"/>
         <line x1="99" y1="100" x2="121" y2="103" stroke="#b5835a" stroke-width="2.5"/>
       </g>`
    : `<rect x="102" y="92" width="16" height="18" rx="6" fill="${skinColor}" stroke="#22181c" stroke-width="2"/>`;

  const earsSvg =
    character?.id === 'noodle'
      ? `<path d="M78 72 L52 60 L66 84 Z" fill="${skinColor}" stroke="#22181c" stroke-width="2"/>
         <path d="M142 72 L168 60 L154 84 Z" fill="${skinColor}" stroke="#22181c" stroke-width="2"/>`
      : `<circle cx="77" cy="76" r="6" fill="${skinColor}" stroke="#22181c" stroke-width="2"/>
         <circle cx="143" cy="76" r="6" fill="${skinColor}" stroke="#22181c" stroke-width="2"/>`;

  let hairSvg = '';
  if (headMutation?.svgKey === 'disco_head') {
    hairSvg = `
      <g class="mut-head mut-disco">
        <circle cx="110" cy="48" r="24" fill="#d9ecff" stroke="#3a506b" stroke-width="2.4"/>
        <path d="M88 48 H132 M92 36 H128 M92 60 H128 M110 24 V72 M98 28 V68 M122 28 V68" stroke="#6c757d" stroke-width="1.3"/>
        <polygon points="103,38 112,38 112,48 103,48" fill="#ffffff" opacity="0.9"/>
        <circle cx="78" cy="30" r="3" fill="#ffbe0b"/>
        <circle cx="145" cy="32" r="3.5" fill="#ff006e"/>
        <circle cx="140" cy="18" r="2.5" fill="#3a86ff"/>
      </g>`;
  } else if (headMutation?.svgKey === 'broccoli_hair') {
    hairSvg = `
      <g class="mut-head mut-broccoli">
        <circle cx="88" cy="48" r="15" fill="#38b000" stroke="#1b4332" stroke-width="2.2"/>
        <circle cx="110" cy="40" r="18" fill="#2d9300" stroke="#1b4332" stroke-width="2.2"/>
        <circle cx="132" cy="48" r="15" fill="#38b000" stroke="#1b4332" stroke-width="2.2"/>
        <circle cx="99" cy="33" r="10" fill="#70e000"/>
        <circle cx="122" cy="35" r="9" fill="#70e000"/>
      </g>`;
  } else if (character?.id === 'noodle') {
    hairSvg = `
      <path d="M82 62 C82 34, 138 34, 138 62 Z" fill="#a42429" stroke="#22181c" stroke-width="2.2"/>
      <circle cx="110" cy="36" r="6" fill="#f3d98b" stroke="#22181c" stroke-width="1.8"/>`;
  } else if (character?.id === 'pickles') {
    hairSvg = `
      <path d="M78 68 C74 36, 146 36, 142 68 C134 54, 122 50, 110 52 C98 50, 86 54, 78 68 Z" fill="#7f5539" stroke="#22181c" stroke-width="2.2"/>`;
  } else if (character?.id === 'gloop') {
    hairSvg = `
      <path d="M78 66 C78 38, 142 38, 142 66 C132 54, 88 54, 78 66 Z" fill="#adb5bd" stroke="#22181c" stroke-width="2.2"/>
      <rect x="82" y="45" width="56" height="8" rx="4" fill="#1d4e89" stroke="#22181c" stroke-width="1.8"/>`;
  } else {
    hairSvg = `
      <path d="M78 68 C78 38, 142 38, 142 68 C130 56, 90 56, 78 68 Z" fill="#6f4e37" stroke="#22181c" stroke-width="2.2"/>`;
  }

  return `
    ${neckSvg}
    <g transform="translate(0, ${headYOffset})">
      ${earsSvg}
      <circle cx="110" cy="74" r="30" fill="${skinColor}" stroke="#22181c" stroke-width="2.5"/>
      ${hairSvg}
    </g>`;
}

function renderEyesLayer(character, mutations) {
  const headMutation = getMutationBySlot(mutations, 'head');
  const eyesMutation = getMutationBySlot(mutations, 'eyes');
  const headYOffset = headMutation?.svgKey === 'accordion_neck' ? -14 : 0;

  let eyesSvg = '';
  if (!eyesMutation) {
    const glasses =
      character?.id === 'barnaby'
        ? `<circle cx="98" cy="73" r="9.5" fill="none" stroke="#2b2d42" stroke-width="2.2"/>
           <circle cx="122" cy="73" r="9.5" fill="none" stroke="#2b2d42" stroke-width="2.2"/>
           <line x1="107.5" y1="73" x2="112.5" y2="73" stroke="#2b2d42" stroke-width="2.2"/>`
        : '';
    eyesSvg = `
      <circle cx="98" cy="73" r="4.2" fill="#22181c"/>
      <circle cx="122" cy="73" r="4.2" fill="#22181c"/>
      <circle cx="99.5" cy="71.5" r="1.4" fill="#ffffff"/>
      <circle cx="123.5" cy="71.5" r="1.4" fill="#ffffff"/>
      ${glasses}`;
  } else if (eyesMutation.svgKey === 'bug_eyes') {
    eyesSvg = `
      <g class="mut-eyes mut-bug">
        <line x1="97" y1="72" x2="86" y2="54" stroke="#70e000" stroke-width="5" stroke-linecap="round"/>
        <line x1="123" y1="72" x2="136" y2="52" stroke="#70e000" stroke-width="5" stroke-linecap="round"/>
        <circle cx="85" cy="52" r="10.5" fill="#ffffff" stroke="#22181c" stroke-width="2.2"/>
        <circle cx="137" cy="50" r="11.5" fill="#ffffff" stroke="#22181c" stroke-width="2.2"/>
        <circle cx="82" cy="53" r="4.5" fill="#22181c"/>
        <circle cx="141" cy="49" r="5" fill="#22181c"/>
      </g>`;
  } else if (eyesMutation.svgKey === 'flashlight_eyes') {
    eyesSvg = `
      <g class="mut-eyes mut-flashlight">
        <polygon points="97,73 56,56 56,90" fill="#ffbe0b" opacity="0.32"/>
        <polygon points="123,73 164,56 164,90" fill="#ffbe0b" opacity="0.32"/>
        <circle cx="98" cy="73" r="7.5" fill="#ffea00" stroke="#e85d04" stroke-width="2.2"/>
        <circle cx="122" cy="73" r="7.5" fill="#ffea00" stroke="#e85d04" stroke-width="2.2"/>
        <circle cx="98" cy="73" r="3" fill="#ffffff"/>
        <circle cx="122" cy="73" r="3" fill="#ffffff"/>
      </g>`;
  } else if (eyesMutation.svgKey === 'bubble_goggles') {
    eyesSvg = `
      <g class="mut-eyes mut-bubbles">
        <circle cx="97" cy="73" r="9.5" fill="#90e0ef" stroke="#ff006e" stroke-width="2.8"/>
        <circle cx="123" cy="73" r="9.5" fill="#90e0ef" stroke="#ff006e" stroke-width="2.8"/>
        <line x1="106.5" y1="73" x2="113.5" y2="73" stroke="#ff006e" stroke-width="2.8"/>
        <circle cx="72" cy="60" r="6" fill="#caf0f8" stroke="#00b4d8" stroke-width="1.5" opacity="0.85"/>
        <circle cx="148" cy="56" r="8" fill="#caf0f8" stroke="#ff70a6" stroke-width="1.5" opacity="0.85"/>
        <circle cx="155" cy="40" r="4.5" fill="#caf0f8" stroke="#00b4d8" stroke-width="1.5" opacity="0.85"/>
      </g>`;
  }

  return `<g transform="translate(0, ${headYOffset})">${eyesSvg}</g>`;
}

function renderMouthLayer(mutations) {
  const headMutation = getMutationBySlot(mutations, 'head');
  const mouthMutation = getMutationBySlot(mutations, 'mouth');
  const headYOffset = headMutation?.svgKey === 'accordion_neck' ? -14 : 0;

  let mouthSvg = '';
  if (!mouthMutation) {
    mouthSvg = `<path d="M100 88 Q110 95 120 88" fill="none" stroke="#22181c" stroke-width="2.5" stroke-linecap="round"/>`;
  } else if (mouthMutation.svgKey === 'kazoo_voice') {
    mouthSvg = `
      <g class="mut-mouth mut-kazoo">
        <polygon points="108,87 136,80 136,94" fill="#ffbe0b" stroke="#8a5a00" stroke-width="2"/>
        <circle cx="146" cy="78" r="2.5" fill="#ff006e"/>
        <circle cx="152" cy="88" r="2.8" fill="#3a86ff"/>
        <circle cx="144" cy="96" r="2.5" fill="#38b000"/>
      </g>`;
  } else if (mouthMutation.svgKey === 'bubblegum_beard') {
    mouthSvg = `
      <g class="mut-mouth mut-bubblegum">
        <circle cx="122" cy="92" r="14" fill="#ff70a6" stroke="#c9184a" stroke-width="2.2" opacity="0.92"/>
        <ellipse cx="117" cy="86" rx="4" ry="2.5" fill="#ffffff" opacity="0.7"/>
      </g>`;
  } else if (mouthMutation.svgKey === 'sneeze_glitter') {
    mouthSvg = `
      <g class="mut-mouth mut-glitter">
        <path d="M100 86 Q110 96 120 86 Z" fill="#a42429" stroke="#22181c" stroke-width="2"/>
        <polygon points="136,84 139,90 145,90 140,94 142,100 136,96 130,100 132,94 127,90 133,90" fill="#ffbe0b"/>
        <circle cx="150" cy="80" r="3" fill="#ff006e"/>
        <circle cx="148" cy="98" r="2.5" fill="#3a86ff"/>
      </g>`;
  }

  return `<g transform="translate(0, ${headYOffset})">${mouthSvg}</g>`;
}

export function renderHeroSvg(character, mutations = [], { label = 'Hero' } = {}) {
  const auraMutation = getMutationBySlot(mutations, 'aura');
  const feetMutation = getMutationBySlot(mutations, 'feet');
  const handsMutation = getMutationBySlot(mutations, 'hands');
  const headMutation = getMutationBySlot(mutations, 'head');

  return `<svg viewBox="0 0 220 220" role="img" aria-label="${label}" class="hero-svg">
    <ellipse cx="110" cy="204" rx="58" ry="10" fill="currentColor" opacity="0.12"/>
    ${renderAuraLayer(auraMutation)}
    ${renderFeetLayer(feetMutation)}
    ${renderHandsLayer(handsMutation)}
    ${renderTorsoLayer(character)}
    ${renderHeadAndHairLayer(character, headMutation)}
    ${renderEyesLayer(character, mutations)}
    ${renderMouthLayer(mutations)}
  </svg>`;
}

export function renderMonsterSvg(svgKey, label = 'Monster') {
  switch (svgKey) {
    case 'pixies':
      return `<svg viewBox="0 0 220 200" role="img" aria-label="${label}" class="monster-svg">
        <ellipse cx="110" cy="182" rx="64" ry="10" fill="currentColor" opacity="0.12"/>
        <g transform="translate(46,42)">
          <ellipse cx="14" cy="24" rx="16" ry="8" transform="rotate(-25 14 24)" fill="#caf0f8" stroke="#0077b6" stroke-width="2" opacity="0.8"/>
          <ellipse cx="42" cy="24" rx="16" ry="8" transform="rotate(25 42 24)" fill="#caf0f8" stroke="#0077b6" stroke-width="2" opacity="0.8"/>
          <circle cx="28" cy="28" r="16" fill="#0096c7" stroke="#03045e" stroke-width="2.2"/>
          <polygon points="12,24 2,14 14,16" fill="#0096c7" stroke="#03045e" stroke-width="1.8"/>
          <polygon points="44,24 54,14 42,16" fill="#0096c7" stroke="#03045e" stroke-width="1.8"/>
          <circle cx="22" cy="25" r="3" fill="#ffbe0b"/><circle cx="34" cy="25" r="3" fill="#ffbe0b"/>
          <path d="M21 34 Q28 39 35 34" fill="none" stroke="#03045e" stroke-width="2"/>
        </g>
        <g transform="translate(116,28)">
          <ellipse cx="14" cy="24" rx="16" ry="8" transform="rotate(-25 14 24)" fill="#caf0f8" stroke="#0077b6" stroke-width="2" opacity="0.8"/>
          <ellipse cx="42" cy="24" rx="16" ry="8" transform="rotate(25 42 24)" fill="#caf0f8" stroke="#0077b6" stroke-width="2" opacity="0.8"/>
          <circle cx="28" cy="28" r="15" fill="#00b4d8" stroke="#03045e" stroke-width="2.2"/>
          <circle cx="23" cy="25" r="2.8" fill="#ffbe0b"/><circle cx="33" cy="25" r="2.8" fill="#ffbe0b"/>
          <path d="M22 33 Q28 38 34 33" fill="none" stroke="#03045e" stroke-width="2"/>
        </g>
        <g transform="translate(82,88)">
          <ellipse cx="12" cy="22" rx="18" ry="9" transform="rotate(-22 12 22)" fill="#caf0f8" stroke="#0077b6" stroke-width="2" opacity="0.85"/>
          <ellipse cx="44" cy="22" rx="18" ry="9" transform="rotate(22 44 22)" fill="#caf0f8" stroke="#0077b6" stroke-width="2" opacity="0.85"/>
          <rect x="18" y="34" width="20" height="28" rx="8" fill="#0077b6" stroke="#03045e" stroke-width="2.2"/>
          <circle cx="28" cy="24" r="18" fill="#00b4d8" stroke="#03045e" stroke-width="2.4"/>
          <polygon points="10,20 0,8 14,12" fill="#00b4d8" stroke="#03045e" stroke-width="2"/>
          <polygon points="46,20 56,8 42,12" fill="#00b4d8" stroke="#03045e" stroke-width="2"/>
          <circle cx="21" cy="22" r="3.2" fill="#ffbe0b"/><circle cx="35" cy="22" r="3.2" fill="#ffbe0b"/>
          <path d="M20 31 Q28 38 36 31" fill="none" stroke="#03045e" stroke-width="2.2"/>
        </g>
      </svg>`;

    case 'devils_snare':
      return `<svg viewBox="0 0 220 200" role="img" aria-label="${label}" class="monster-svg">
        <ellipse cx="110" cy="182" rx="74" ry="11" fill="currentColor" opacity="0.14"/>
        <path d="M40 176 C30 118, 72 90, 52 38" fill="none" stroke="#1b4332" stroke-width="14" stroke-linecap="round"/>
        <path d="M180 176 C192 114, 150 86, 174 34" fill="none" stroke="#1b4332" stroke-width="14" stroke-linecap="round"/>
        <path d="M76 178 C62 128, 108 100, 90 26" fill="none" stroke="#2d6a4f" stroke-width="15" stroke-linecap="round"/>
        <path d="M144 178 C158 128, 114 96, 134 28" fill="none" stroke="#2d6a4f" stroke-width="15" stroke-linecap="round"/>
        <path d="M52 138 C90 120, 130 120, 168 142" fill="none" stroke="#081c15" stroke-width="12" stroke-linecap="round"/>
        <circle cx="110" cy="112" r="24" fill="#081c15" stroke="#40916c" stroke-width="3"/>
        <circle cx="101" cy="109" r="4.5" fill="#ffbe0b"/>
        <circle cx="119" cy="109" r="4.5" fill="#ffbe0b"/>
        <path d="M98 122 Q110 116 122 122" fill="none" stroke="#74c69d" stroke-width="2.5"/>
      </svg>`;

    case 'monster_book':
      return `<svg viewBox="0 0 220 200" role="img" aria-label="${label}" class="monster-svg">
        <ellipse cx="110" cy="180" rx="68" ry="10" fill="currentColor" opacity="0.14"/>
        <path d="M44 136 L176 136 L166 164 L54 164 Z" fill="#582f0e" stroke="#22181c" stroke-width="2.5"/>
        <path d="M48 128 L172 128 L166 142 L54 142 Z" fill="#f8f9fa" stroke="#adb5bd" stroke-width="2"/>
        <path d="M42 74 L178 62 L176 112 L44 122 Z" fill="#7f4f24" stroke="#22181c" stroke-width="2.5"/>
        <polygon points="58,121 66,136 74,120" fill="#ffffff" stroke="#22181c" stroke-width="1.5"/>
        <polygon points="84,119 92,135 100,118" fill="#ffffff" stroke="#22181c" stroke-width="1.5"/>
        <polygon points="114,116 122,132 130,115" fill="#ffffff" stroke="#22181c" stroke-width="1.5"/>
        <polygon points="142,114 150,130 158,113" fill="#ffffff" stroke="#22181c" stroke-width="1.5"/>
        <path d="M98 124 Q112 152 128 134" fill="#e63946" stroke="#9d0208" stroke-width="2"/>
        <circle cx="84" cy="78" r="10" fill="#ffbe0b" stroke="#22181c" stroke-width="2"/>
        <circle cx="112" cy="74" r="11" fill="#ffbe0b" stroke="#22181c" stroke-width="2"/>
        <circle cx="140" cy="72" r="10" fill="#ffbe0b" stroke="#22181c" stroke-width="2"/>
        <circle cx="84" cy="78" r="4" fill="#22181c"/>
        <circle cx="112" cy="74" r="4.5" fill="#22181c"/>
        <circle cx="140" cy="72" r="4" fill="#22181c"/>
      </svg>`;

    case 'acromantula':
      return `<svg viewBox="0 0 220 200" role="img" aria-label="${label}" class="monster-svg">
        <ellipse cx="110" cy="182" rx="76" ry="11" fill="currentColor" opacity="0.14"/>
        <g stroke="#2b2118" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none">
          <path d="M84 96 L46 60 L28 104"/>
          <path d="M82 108 L36 94 L20 144"/>
          <path d="M84 120 L42 128 L34 170"/>
          <path d="M90 128 L64 156 L58 178"/>
          <path d="M136 96 L174 60 L192 104"/>
          <path d="M138 108 L184 94 L200 144"/>
          <path d="M136 120 L178 128 L186 170"/>
          <path d="M130 128 L156 156 L162 178"/>
        </g>
        <ellipse cx="110" cy="86" rx="34" ry="26" fill="#3c2f2f" stroke="#1a1414" stroke-width="2.5"/>
        <circle cx="110" cy="120" r="26" fill="#4f3d3d" stroke="#1a1414" stroke-width="2.5"/>
        <circle cx="96" cy="116" r="5" fill="#ffb703"/><circle cx="124" cy="116" r="5" fill="#ffb703"/>
        <circle cx="105" cy="109" r="3.5" fill="#fb8500"/><circle cx="115" cy="109" r="3.5" fill="#fb8500"/>
        <circle cx="90" cy="109" r="2.8" fill="#ffb703"/><circle cx="130" cy="109" r="2.8" fill="#ffb703"/>
        <path d="M98 136 L94 152 L104 140 Z" fill="#f8f9fa" stroke="#1a1414" stroke-width="1.8"/>
        <path d="M122 136 L126 152 L116 140 Z" fill="#f8f9fa" stroke="#1a1414" stroke-width="1.8"/>
      </svg>`;

    case 'dementor':
      return `<svg viewBox="0 0 220 200" role="img" aria-label="${label}" class="monster-svg">
        <ellipse cx="110" cy="184" rx="58" ry="10" fill="#90e0ef" opacity="0.22"/>
        <path d="M110 22 C74 22, 62 66, 56 112 L42 174 L74 156 L92 178 L110 158 L128 178 L146 156 L178 174 L164 112 C158 66, 146 22, 110 22 Z" fill="#1f242d" stroke="#0d1117" stroke-width="2.8"/>
        <ellipse cx="110" cy="60" rx="18" ry="24" fill="#0b0e14"/>
        <circle cx="102" cy="56" r="2.8" fill="#90e0ef"/>
        <circle cx="118" cy="56" r="2.8" fill="#90e0ef"/>
        <path d="M68 100 L44 114 L38 122 M44 114 L46 124" fill="none" stroke="#adb5bd" stroke-width="4" stroke-linecap="round"/>
        <path d="M152 100 L176 114 L182 122 M176 114 L174 124" fill="none" stroke="#adb5bd" stroke-width="4" stroke-linecap="round"/>
        <circle cx="48" cy="62" r="7" fill="#caf0f8" opacity="0.3"/>
        <circle cx="172" cy="70" r="9" fill="#caf0f8" opacity="0.3"/>
      </svg>`;

    case 'basilisk':
    default:
      return `<svg viewBox="0 0 220 200" role="img" aria-label="${label}" class="monster-svg">
        <ellipse cx="110" cy="184" rx="78" ry="11" fill="currentColor" opacity="0.16"/>
        <path d="M36 164 C32 134, 184 134, 180 164 C178 180, 40 180, 36 164 Z" fill="#1b4332" stroke="#081c15" stroke-width="2.8"/>
        <path d="M62 152 C56 106, 80 78, 108 62" fill="none" stroke="#2d6a4f" stroke-width="26" stroke-linecap="round"/>
        <polygon points="84,48 76,22 96,40" fill="#ffbe0b" stroke="#081c15" stroke-width="2"/>
        <polygon points="106,40 110,14 118,40" fill="#ffbe0b" stroke="#081c15" stroke-width="2"/>
        <polygon points="126,46 142,24 134,50" fill="#ffbe0b" stroke="#081c15" stroke-width="2"/>
        <path d="M76 58 C78 36, 146 36, 148 64 L164 84 L126 94 L76 80 Z" fill="#2d6a4f" stroke="#081c15" stroke-width="2.6"/>
        <path d="M98 86 L158 94 L144 108 L92 96 Z" fill="#40916c" stroke="#081c15" stroke-width="2.4"/>
        <polygon points="134,86 140,104 146,88" fill="#ffffff" stroke="#081c15" stroke-width="1.5"/>
        <polygon points="150,86 155,103 159,86" fill="#ffffff" stroke="#081c15" stroke-width="1.5"/>
        <circle cx="114" cy="60" r="8" fill="#ffbe0b" stroke="#081c15" stroke-width="2"/>
        <ellipse cx="114" cy="60" rx="2.4" ry="6" fill="#081c15"/>
        <path d="M160 94 L178 90 L172 96 L180 102" fill="none" stroke="#e63946" stroke-width="2.5" stroke-linecap="round"/>
      </svg>`;
  }
}
