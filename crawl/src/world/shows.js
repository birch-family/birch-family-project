// The interview shows of Floor Two. Each writes to a crawler once enough people follow them. Pure data.
// Three questions a show; every answer is a roll with the stat it leans on. A higher `dc` is a bolder answer
// and wins more people over. Hosts and shows are invented for this game.

const ask = (q, ...answers) => ({ q, answers: answers.map(([text, stat, dc, win, lose]) => ({ text, stat, dc, win, lose })) });

export const SHOWS = [
  {
    id: 'soft-landing', at: 800, name: 'Soft Landings with Pim', host: 'Pim', icon: '🛋️',
    invite: 'Darling! Pim here. We do a cozy little chat for new faces. There’s a sofa. The sofa is lovely. Say yes!',
    intro: 'Pim has six arms and a mug of tea in each. The sofa is, in fairness, lovely.',
    questions: [
      ask('“So! Everyone’s favorite new crawler. How ARE you?”',
        ['“Honestly? Terrified. Is that cake?”', 'cha', 10, 'Pim passes you the cake with four hands. The audience says “aww” as one.', 'You say it with your mouth already full. The front row gets some of it.'],
        ['“Give me that mug and I’ll show you.” (juggle)', 'dex', 14, 'Six mugs in the air. Not a drop spilled. Pim cries a bit.', 'Five mugs in the air. The sixth is in Pim’s lap.'],
        ['“Statistically, better than I should be.”', 'int', 12, 'Pim laughs, then does the math, then stops laughing. The crowd loves it.', 'You explain the statistics. All of them.']),
      ask('“And who are you doing it all for, down there?”',
        ['Look into the camera and tell them.', 'cha', 13, 'It goes very quiet. Somebody in the control room blows their nose.', 'You look into the wrong camera. It’s very moving for that wall.'],
        ['“Whoever’s got the snacks.”', 'cha', 10, 'Big laugh. Somebody throws you a snack.', 'It gets one laugh. It was yours.'],
        ['Say nothing. Flex.', 'str', 14, 'A sleeve gives way. It’s a good sleeve to lose.', 'Something gives way. It isn’t the sleeve.']),
      ask('“Last one, sweetheart. Anything to say to the monsters?”',
        ['“Run.”', 'str', 14, 'You say it so quietly that Pim edges off the sofa.', 'Your voice cracks. “Ruh-un.”'],
        ['“No hard feelings. Mostly.”', 'cha', 11, 'Pim puts it on a cushion. The cushion sells out.', 'A monster in the third row says “mostly?”'],
        ['Hold your breath until the credits.', 'con', 13, 'Ninety seconds. The band plays along. You get a standing ovation.', 'You fall gently off the sofa.']),
    ],
  },
  {
    id: 'the-hard-chair', at: 12000, name: 'The Hard Chair', host: 'Judge Vantz', icon: '🪑',
    invite: 'You are requested to attend. You may bring one lie. Judge Vantz will find it.',
    intro: 'The chair is metal and slightly too short. Judge Vantz is a tall gray shape who does not blink, and has a folder.',
    questions: [
      ask('“You hit a goblin from behind. Defend that.”',
        ['“They had three friends in front.”', 'int', 13, 'Vantz turns a page. “That is, in fact, correct.” The crowd gasps.', '“Two friends,” says Vantz, and holds up the photo.'],
        ['“I’d do it again. Turn round.”', 'str', 16, 'Vantz almost smiles. Nobody has seen that before. It trends.', 'Vantz turns round. Vantz is the same on that side.'],
        ['Cry a little.', 'cha', 14, 'One tear, perfectly lit. Vantz offers you a tissue and is booed for being late with it.', 'It’s ugly crying. There’s a hiccup.']),
      ask('“Some say you’re just lucky.”',
        ['Flip a coin. Call it.', 'dex', 15, 'It lands on its edge. You shrug like that’s normal.', 'It rolls under the chair. You go after it. For a while.'],
        ['“Luck’s what they call it when you’ve practiced.”', 'cha', 13, 'You can hear people writing that down.', 'You get the words in the wrong order, all of them.'],
        ['List every single fight, in order.', 'int', 16, 'It takes four minutes. By the end they’re chanting it with you.', 'You forget number three. Vantz hasn’t.']),
      ask('“The light in here is very hot. Are you uncomfortable?”',
        ['“No.” (you are on fire, slightly)', 'con', 14, 'You don’t move until the credits. The smoke is put down to charisma.', '“Yes yes yes yes yes.”'],
        ['Swap chairs with Vantz.', 'cha', 17, 'Vantz sits in it before realizing. The clip gets a hundred million views.', 'Vantz stays put. You’re standing up now. It’s been a while.'],
        ['Unscrew the bulb.', 'dex', 14, 'Darkness. A pause. Your voice: “Next question.” They go wild.', 'You unscrew the other bulb. The important one.']),
    ],
  },
  {
    id: 'late-one', at: 45000, name: 'The Late One, Live', host: 'Rosalind Blaze', icon: '🌙',
    invite: 'It’s Rosalind. THE Rosalind. My other guest exploded. Be here in five and wear something loud.',
    intro: 'A full band, a skyline made of light, and Rosalind Blaze in a dress that’s partly on fire on purpose. Four hundred people already know your name.',
    questions: [
      ask('“They tell me you’ll fight anything. Will you fight my drummer?”',
        ['Walk over. Bow. Pick up the sticks.', 'dex', 16, 'You trade eight bars. The drummer bows back. The roof comes off.', 'You come in on the wrong beat, with confidence.'],
        ['Arm-wrestle the drummer.', 'str', 16, 'All four of the drummer’s arms. One at a time. Then together.', 'The drummer lets you win. Everybody can tell.'],
        ['“I’ve heard the drummer. I surrender.”', 'cha', 14, 'Rosalind has to hold on to the desk. The drummer plays you a rimshot.', 'It’s a joke about drumming, told to a drummer with four hammers.']),
      ask('“Everyone wants to know: what’s the plan for Floor Three?”',
        ['Tell the truth: there isn’t one.', 'cha', 14, 'It gets the biggest cheer of the night. Nobody else has one either.', 'You can hear the odds on you changing.'],
        ['Draw it on her cue cards.', 'int', 17, 'It’s brilliant, and it has a dragon in it. Rosalind keeps the card.', 'It’s mostly a dragon.'],
        ['“Same as Floor Two. Louder.”', 'con', 15, 'You shout the last word and hold it for eleven seconds. The band joins in.', 'Your voice gives up at “Lou”.']),
      ask('“Thirty seconds, live, whole galaxy watching. It’s yours.”',
        ['Say hello to everyone at home, by name.', 'int', 16, 'You remember them all. Somewhere, a very small kid falls off a couch.', 'You remember most of them. Somebody named Gary will never forgive you.'],
        ['Get the whole crowd to sing.', 'cha', 17, 'Four hundred people, one song, in tune. Rosalind just puts down her cards.', 'They sing. It’s a different song.'],
        ['Backflip off the desk.', 'dex', 17, 'You land it, and a light falls exactly where you’d been. The freeze frame is on T-shirts by morning.', 'You land most of it.']),
    ],
  },
];
export const SHOW_BY_ID = new Map(SHOWS.map((s) => [s.id, s]));

/** The next show that would like to have this crawler on, or null. One at a time, and never the same one twice. */
export function inviteDue(c, followers) {
  const done = new Set((c.shows || []).map((s) => s.id));
  return SHOWS.find((s) => !done.has(s.id) && followers >= s.at) || null;
}
