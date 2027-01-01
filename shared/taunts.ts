// Every message a player can be offered during a game: after finishing a turn,
// after throwing a Sucker Punch, or after taking one.
//
// Each group lists the facts that must all be true before its lines are dealt.
// "I" is the player sending the taunt and "they" is the opponent who reads it.
// src/game/lineFacts.ts works the facts out from the game and the play.
//
// Adding or changing a line:
// - It must hold every time its group's facts do. Need more to be true? Add a fact.
// - Keep it to 45 characters, so it fits its button in the picker.
// - Cocky, sarcastic, and petty. Mock the rolls, the score, and the ego, not the
//   person's looks, age, family, or smarts.
// - Clean enough for a 4+ age rating: no swearing, gambling, or cruelty.
// - Players are often strangers, so it can't sound like flirting, watching them,
//   or a threat outside the game.
// - Never remove an id. Old games still show it and older apps may still send
//   it. Add 'retired' to stop dealing it. New text shows in old games too, so
//   once a store release has a line, retire it instead of changing the joke.
//
// This file imports nothing, so the Edge Function can share it as is.

// The play a taunt answers, as saved with it.
export type TauntScenario =
  | 'base'
  | 'four-kind'
  | 'full-house'
  | 'punch-landed'
  | 'punch-missed'
  | 'punched'
  | 'scratch'
  | 'straight'
  | 'sucker-roll';

export type TauntFact =
  | Exclude<TauntScenario, 'base'>
  // Never true.
  | 'retired'
  // They roll next: I finished a turn, or my punch landed and they replay one.
  | 'their-move'
  // My turn's score. Good is 24 or more, or the turn that earned my upper bonus.
  // So-so is any other points, tiny is 1 to 9, and a zero is not a Sucker Deal.
  | 'good-score'
  | 'so-so-score'
  | 'tiny-score'
  | 'played-a-zero'
  // A good score, or a landed punch that erased points.
  | 'good-play'
  // A small straight that scored.
  | 'small-straight'
  // Five of a kind for 50 in the Sucker box, for the +50 bonus, or for a score
  // that wasn't even good.
  | 'scored-the-sucker'
  | 'sucker-bonus'
  | 'first-sucker-bonus'
  | 'wasted-sucker'
  // How a good score came about.
  | 'good-on-first-roll'
  | 'good-after-extra-roll'
  | 'good-after-mulligan'
  // Tokens spent on a turn that scored 0.
  | 'paid-for-a-zero'
  // The standings: 20 or 60 points apart, or within 5 after equal turns.
  | 'ahead'
  | 'way-ahead'
  | 'behind'
  | 'way-behind'
  | 'neck-and-neck'
  // When in the game.
  | 'my-first-turn'
  | 'i-have-turns-left'
  | 'they-have-turns-left'
  // They have a turn coming that I could punch: any but one that ends the game.
  | 'i-can-punch-again'
  // Only their last turn is left. I lead by less than 60, or by at least 60 even
  // if they punch the turn I just played.
  | 'their-last-chance'
  | 'they-need-a-miracle'
  // Whether they can pay for a punch at the turn I just played.
  | 'they-can-punch'
  | 'they-cant-punch'
  // They landed a punch on me and I have not thrown one since.
  | 'i-owe-a-punch'
  // I hold at least 5 more tokens than they do.
  | 'token-rich'
  // What my punch hit, and how.
  | 'punched-points'
  | 'punched-25-or-more'
  | 'punched-a-sucker'
  | 'punched-a-zero'
  | 'landed-at-20-or-less'
  | 'landed-counterpunch'
  | 'landed-revenge-punch'
  | 'missed-at-60-or-more'
  | 'missed-at-20-or-less'
  // With 'punched': their punch erased my last turn and I have not rolled its
  // replay yet. What it erased:
  | 'lost-points'
  | 'lost-25-or-more'
  | 'lost-a-sucker'
  | 'lost-a-large-straight'
  | 'lost-a-full-house'
  | 'lost-my-bonus'
  | 'lost-a-zero'
  | 'lost-a-sucker-deal'
  // How it landed. Again: at least their second hit since I last threw one.
  | 'hit-at-20-or-less'
  | 'hit-at-60-or-more'
  | 'hit-by-counterpunch'
  | 'hit-by-revenge-punch'
  | 'punched-again'
  // The standings: 20 or more behind even with that turn, in front even without
  // it, or in front only with it.
  | 'was-losing-anyway'
  | 'still-winning'
  | 'lost-the-lead'
  // That turn's box is the only one I have left.
  | 'punched-my-last-box'
  // They can't pay for a punch at my replay, or have no tokens at all.
  | 'they-cant-afford-another'
  | 'they-spent-their-last-token'
  // They have a turn coming that I could punch, and whether I can pay for it.
  | 'i-can-get-even'
  | 'i-cant-get-even'
  // They sent a taunt with the punch.
  | 'they-gloated'
  // My taunt about that turn invited a punch.
  | 'i-tempted-them'
  // My turn replayed one they punched: whether it left me with more points than
  // that one had, or put a Sucker in the Sucker box both times.
  | 'replayed-a-punch'
  | 'replay-beat-it'
  | 'replay-fell-short'
  | 'replay-sucker-again';

type LineGroup = { when: readonly TauntFact[]; lines: Readonly<Record<string, string>> };

const groups = [
  // ------------------------------------------------------------- Any play
  {
    when: [],
    lines: {
      'reroll-talent': "You can't reroll talent.",
      'little-personal': 'Nothing personal. Okay, a little personal.',
      'dice-want-out': 'Your dice told me they want out.',
      'snacks-for-meltdown': 'I brought snacks for your meltdown.',
      'sucker-reading-this': 'Somewhere, a Sucker is reading this.',
      'in-your-head': "I'm in your head. I redecorated.",
      'you-look-nervous': 'I hope you packed a spare ego.',
      'all-day-problems': "I've got all day. You've got problems.",
      'read-this-slowly': 'How do you spell Sucker? Y-O-U.',
      'grandma-rolls-better': 'My grandma rolls better than you. Asleep.',
      'confidence-looks-weird': 'Careful. Confidence looks weird on you.',
      'named-a-die-after-you': 'I named a die after you. It never shows up.',
      'favorite-to-annoy': 'I have a whole list of these. Get comfy.',
      'adorable-strategy': 'Your strategy is adorable. What is it?',
      'relax-your-shoulders': 'My trash talk has its own fan club.',
      'practiced-in-mirror': 'I practiced this insult in the mirror.',
      'going-to-be-nice': 'I was going to be nice. It passed.',
      'dice-trust-issues': 'Your dice and I have a group chat. Awkward.',
      'trash-talk-barely': 'I talk trash better than I roll. Barely.',
      'hate-you-winning': "I'm not competitive. I just hate you winning.",
      'in-my-voice': 'Please read this in a villain voice. Thanks.',
      'had-a-meaner-one': "I had a meaner one. You're welcome.",
      'roses-are-red': "Roses are red. You're a Sucker.",
      'still-be-friends': 'We can still be friends. Not today.',
      'trash-talk-my-mom': "Don't worry, I'd trash talk my own mom.",
      'nobody-asked': "Nobody asked, but I'm amazing.",
      'chaos-and-excuses': 'I came here to roll dice and hurt feelings.',
      'about-to-be-salty': "Drink some water. You're about to be salty.",
      'sorry-in-advance': 'I wrote you an apology. Then I ate it.',
      'clap-or-cry': 'Please clap. Or cry. I accept both.',
      'youd-get-lonely': "I'd stop, but I'm on a roll.",
      'your-misery': 'I laughed at this before I sent it.',
    },
  },
  {
    when: ['their-move'],
    lines: {
      'your-move': 'Your move, Sucker.',
      'roll-better': 'Roll better, Sucker.',
      'take-your-time': "Take your time. It won't help.",
      'disappoint-us-both': 'Go ahead. Disappoint us both.',
      'dice-look-worried': 'Your dice are waiting. They look worried.',
      'somebodys-watching': "Your turn. I'll alert the media.",
      'pre-unimpressed': "Whatever you roll, I'm unimpressed.",
      'mess-this-up': "Let's see you mess this up.",
      'ill-wait-cry-first': "I'll wait. Cry first if you need to.",
      'roll-the-good-numbers': 'Try rolling the good numbers.',
      'smell-fear': 'The dice can smell fear, you know.',
      'tick-tock': "I'm starting a timer. For dramatic effect.",
      'dice-are-the-cubes': 'Your turn. The dice are the cubes.',
      'shake-harder': 'Shake the dice. Points might fall out.',
      'surprise-me': 'Go on. Surprise me. For once.',
      'beg-a-little': 'Roll now, regret later.',
      'quick-and-sad': 'This should be quick. And sad.',
      'they-dont-bite': "The dice won't bite. They might laugh.",
      'say-good-luck': "I'd say good luck, but I'd be lying.",
      'think-harder': 'Think hard. Think harder. Never mind.',
      'ready-when-you-are': "Ready when you are. You're not, are you?",
      'do-your-worst': 'Do your worst. You usually do.',
      'could-use-a-laugh': 'Go on, roll. I could use a laugh.',
      'my-condolences': 'The dice are all yours. My condolences.',
      'do-it-fast': "If you're going to roll badly, do it fast.",
      'done-panicking': "Whenever you're done panicking.",
      'ask-the-dice-nicely': 'Ask the dice nicely. They know about you.',
      'any-strategy': 'Pick a strategy. Any strategy.',
      'dear-dice': 'Dear dice: be mean to this one.',
      'lowered-expectations': "I've lowered my expectations for you.",
      'you-missed-me': "Be honest. You were hoping I'd quit.",
    },
  },
  {
    when: ['good-play'],
    lines: {
      'who-is-sucker': "Who's the Sucker now?",
      'easy-its-a-curse': "I make this look easy. It's a curse.",
      'somebody-stop-me': 'Somebody stop me. Not you, obviously.',
      'id-go-easy': 'That was half my talent. Tops.',
      'screenshot-it': "Screenshot it. It'll last longer.",
      'did-that-hurt': 'Did that hurt? It looked like it hurt.',
      'for-you-with-love': 'Ta-da! Please hold your tears.',
      'theres-a-quiz': "Write that down. There's a quiz.",
      'complaints-to-the-dice': 'Please direct complaints to the dice.',
      'dont-need-to-trash-talk': "I don't even need to trash talk. But I will.",
      'crowd-goes-mild': "And the crowd goes mild. It's just you.",
      'only-your-dignity': "Relax. It's only your dignity.",
      'take-it-badly': "Don't take it personally. Take it badly.",
      'hear-you-sighing': 'I can hear you sighing from here.',
      'dice-rooting-for-me': 'Even your dice are rooting for me.',
      'gloating-to-do': 'Hurry up. I have gloating to do.',
      'about-to-brag': "Not to brag, but I'm about to brag.",
      autograph: "Want an autograph while you're here?",
      'humility-pass': "I'm told humility is nice. Pass.",
    },
  },
  {
    when: ['good-score'],
    lines: {
      'beat-that': 'Beat that, Sucker.',
      'dice-love-me': 'My dice love me. Yours just put up with you.',
      'left-some-points': 'I left you some points. Not many.',
      'what-a-turn-looks-like': "That's what a turn looks like.",
      'comes-with-an-apology': 'That score should come with an apology.',
      'look-at-those-points': 'Look at those points. LOOK at them.',
      'sit-down-for-that-one': 'You may want to sit down for that one.',
      'frame-but-humble': "I'd frame that turn, but I'm humble.",
      'stare-at-it': 'Go ahead, admire my score. I did.',
      'get-comfortable': "Top that. I'll get comfortable.",
    },
  },
  {
    when: ['so-so-score', 'ahead'],
    lines: {
      'not-pretty': 'Not pretty. Neither is your scorecard.',
    },
  },
  {
    when: ['so-so-score'],
    lines: {
      'slow-and-steady': 'Slow and steady beats you, too.',
      'boring-points': 'That turn was wearing sweatpants.',
      'subtle-genius': "It's subtle. Geniuses get it.",
      'turn-for-charity': 'That turn was for charity.',
      'zero-modesty': 'Modest score. Zero modesty.',
      'it-adds-up': "Don't laugh. It adds up.",
      'not-my-best-work': 'Not my best work. Good enough for you.',
    },
  },
  {
    when: ['so-so-score', 'i-have-turns-left'],
    lines: {
      'pacing-myself': "I'm pacing myself. You should worry.",
      'saving-the-good-one': 'My good dice are on their lunch break.',
      'take-the-rest': "I'll take it. Then I'll take the rest.",
      'little-by-little': 'Little by little, you lose.',
      'just-the-appetizer': 'That turn was just the appetizer.',
    },
  },
  {
    when: ['tiny-score'],
    lines: {
      'tactical-nibble': 'I call that a tactical nibble.',
      'laugh-get-it-out': 'Laugh now. Go on. Get it out.',
    },
  },
  {
    when: ['played-a-zero'],
    lines: {
      'meant-to-do-that': 'I meant to do that.',
      'zero-regrets': 'Zero points. Several regrets.',
      'saw-nothing': 'You saw nothing.',
      'still-me': "Don't get excited. I'm still me.",
      'spotting-you-a-few': "I'm spotting you a few. You'll need them.",
      'laugh-ill-remember': "Go ahead, laugh. I'll remember it.",
      'perfect-zero': 'A perfect zero. Emphasis on perfect.',
      'congrats-on-my-zero': 'Congrats on my zero.',
      'screenshot-and-were-done': 'That turn has been fired.',
      'wont-happen-again': "Enjoy my zero. It won't happen again.",
      'dice-and-i-not-speaking': "My dice and I aren't speaking.",
    },
  },
  {
    when: ['paid-for-a-zero'],
    lines: {
      'all-that': 'All that for THAT?',
      'paid-for-that-zero': 'I paid for that zero. Say nothing.',
      'expensive-nothing': 'That was an expensive nothing.',
      'zero-is-nonrefundable': 'I asked. That zero is nonrefundable.',
    },
  },

  // --------------------------------------------------------- What I played
  {
    when: ['sucker-roll'],
    lines: {
      sucker: 'SUCKER!',
      'five-dice-sucker': 'Five dice. One Sucker.',
      'name-of-game': "Even the dice know you're a Sucker.",
      'one-of-a-kind': 'My dice had quintuplets. Send gifts.',
      'say-the-name': 'Say the name of the game. Say it.',
      'dice-voted': 'The dice took a vote. Unanimous.',
      'five-friends': 'Five matching dice say hello.',
      'count-them': "Count them. Five. I'll wait.",
      'ordered-them-that-way': 'Five of the same. I ordered them that way.',
    },
  },
  {
    when: ['sucker-roll', 'good-score', 'they-can-punch'],
    lines: {
      'punch-me': 'Punch me. I dare you.',
    },
  },
  {
    when: ['sucker-roll', 'scored-the-sucker'],
    lines: {
      'fifty-whole-taunt': "Fifty. That's the whole taunt.",
      'fifty-breathe': 'Fifty points. Breathe, Sucker.',
    },
  },
  {
    when: ['sucker-roll', 'sucker-bonus'],
    lines: {
      'another-sucker': "ANOTHER Sucker. I can't stop.",
      'plus-fifty': 'Plus fifty. Because I felt like it.',
    },
  },
  {
    when: ['sucker-roll', 'first-sucker-bonus'],
    lines: {
      'two-suckers-three-with-you': "That's two Suckers. Three with you.",
    },
  },
  {
    when: ['sucker-roll', 'wasted-sucker'],
    lines: {
      'sucker-for-that': 'I rolled a Sucker for THAT? Ugh.',
      'wasted-one-dont-laugh': "Yes, I wasted a Sucker. Don't laugh.",
    },
  },
  {
    when: ['straight', 'retired'],
    lines: {
      'nothing-crooked': 'Nothing crooked about that beatdown.',
    },
  },
  {
    when: ['straight', 'ahead'],
    lines: {
      'straight-to-top': 'Straight to the top, Sucker.',
    },
  },
  {
    when: ['straight'],
    lines: {
      'straight-face': 'Try to keep a straight face.',
      'line-em-up': "Line 'em up. Knock you down.",
      'not-luck-geometry': "That's not luck. That's geometry.",
      'forty-in-the-bank': 'Five in a row. Forty in the bank.',
      'straight-up-rude': 'That was straight up rude. I know.',
      'lined-up-to-laugh': 'My dice lined up just to laugh at you.',
      'get-in-line': 'Get in line, Sucker.',
    },
  },
  {
    when: ['small-straight'],
    lines: {
      'small-straight-big-problem': 'Small straight. Big problem. For you.',
      'end-of-the-line': "Four in a line. You're at the end of it.",
    },
  },
  {
    when: ['full-house', 'ahead'],
    lines: {
      'second-place-home': 'Make yourself at home in second place.',
    },
  },
  {
    when: ['full-house', 'retired'],
    lines: {
      'my-house': 'House always wins. My house.',
      'no-vacancy': 'No vacancy for Suckers.',
    },
  },
  {
    when: ['full-house'],
    lines: {
      'not-invited': "Full house. You're not invited.",
      doghouse: 'The house is full. Try the doghouse.',
      'rents-due': "Full house. Rent's due, Sucker.",
      'three-two-zero': 'Three of these, two of those, zero for you.',
      'parking-cars': "Party at my house. You're parking cars.",
    },
  },
  {
    when: ['four-kind', 'retired'],
    lines: {
      'four-matched': "Four matched. You didn't.",
    },
  },
  {
    when: ['four-kind'],
    lines: {
      'four-warned': 'Consider yourself four-warned.',
      'four-hate-you': 'Four of a kind, and they all picked me.',
      'zero-sympathy': 'Four of a kind. Zero sympathy.',
      'four-agree': "Four dice agree: you're in trouble.",
      'fifth-die-nice': 'The fifth die was just being nice.',
    },
  },
  {
    when: ['four-kind', 'way-ahead'],
    lines: {
      'one-die-short': 'One die short. Still miles ahead.',
    },
  },
  {
    when: ['scratch', 'i-have-turns-left'],
    lines: {
      'its-an-investment': "That's not a zero. It's an investment.",
      'token-with-your-name': 'One more token with your name on it.',
    },
  },
  {
    when: ['scratch'],
    lines: {
      'zero-swagger': 'Even my zero has swagger.',
      'keeping-interesting': 'Just keeping it interesting, Sucker.',
      'called-strategy': "It's called strategy. Look it up.",
      'sucker-deal-guess-who': "Sucker Deal. Guess who's the Sucker.",
      'you-should-give-up-too': 'I gave up a box. You should give up, too.',
      'pay-with-tears': "I paid with a zero. You'll pay with tears.",
      'box-was-dead-to-me': 'That box was dead to me.',
      'deals-a-deal': "A deal's a deal, Sucker.",
      'token-and-this-message': 'I got a token. You got this message.',
    },
  },
  {
    when: ['scratch', 'retired'],
    lines: {
      'start-scratching': 'Better start scratching.',
      'spotted-one': "I spotted you one. Don't waste it.",
    },
  },
  {
    when: ['good-on-first-roll'],
    lines: {
      'didnt-even-stretch': "One roll. Didn't even stretch.",
      'you-get-four-right': 'First roll. You get four, right?',
      'three-rolls-left-over': 'I had three rolls left. Want them?',
      'supposed-to-be-hard': 'Sorry, was that supposed to be hard?',
    },
  },
  {
    when: ['good-after-extra-roll'],
    lines: {
      'paid-to-ruin-your-day': 'I paid extra to ruin your day.',
      'cost-you-more': "That cost me. It'll cost you more.",
      'worth-every-token': 'I tipped the dice. They delivered.',
    },
  },
  {
    when: ['good-after-mulligan'],
    lines: {
      'take-two-take-that': 'Take two. Take that.',
      'first-draft': 'The first draft was just for practice.',
    },
  },

  // -------------------------------------------------------- The game so far
  {
    when: ['my-first-turn', 'good-score'],
    lines: {
      'so-it-begins': 'And so it begins. It ends badly for you.',
    },
  },
  {
    when: ['my-first-turn'],
    lines: {
      'me-being-nice': 'This is me being nice. Enjoy it.',
      'long-humbling-game': 'Welcome to a long, humbling game.',
      'your-spirits-next': "First turn down. Your spirit's next.",
      'oh-good-its-you': "Oh good, it's you. I needed a win.",
    },
  },
  {
    when: ['ahead', 'they-have-turns-left'],
    lines: {
      'want-a-hint': 'Want a hint? Score more points.',
      'keep-up': 'Is your scorecard buffering?',
      'gap-isnt-closing-itself': "The gap isn't closing itself, you know.",
    },
  },
  {
    when: ['ahead'],
    lines: {
      'great-for-second': "You're doing great. For second.",
      'objects-in-mirror': 'Objects in my mirror are losing.',
      'plan-isnt-working': 'I brought a lead. You brought hope.',
      'dont-look-at-me': "Don't look at me. Look at your scorecard.",
      'lucky-shirt': "Your lucky shirt isn't working.",
      'dice-already-did': "I'd trash talk, but your dice already did.",
      'bakery-rolls': "I've seen better rolls in a bakery.",
      'easier-games': "I'm told there are easier games. Go Fish?",
      'phone-is-embarrassed': 'Your phone is embarrassed for you.',
      'had-me-worried': 'You had me worried for a second. Kidding.',
    },
  },
  {
    when: ['way-ahead', 'they-have-turns-left'],
    lines: {
      'reading-a-book': "I'm up here reading a book. No rush.",
    },
  },
  {
    when: ['way-ahead'],
    lines: {
      'left-handed': "I could've rolled this with my elbows.",
      'directions-to-my-score': 'Do you want directions to my score?',
      'score-is-mean': "I'd read you the score, but it's mean.",
      'too-far-back-to-wave': "I'd wave, but you're too far back.",
      'racing-myself': "At this point, I'm racing myself.",
    },
  },
  {
    when: ['behind', 'i-have-turns-left'],
    lines: {
      'look-behind-you': 'Second place says boo.',
      'enjoy-the-lead': 'Keep that lead warm for me.',
      'let-people-lead': "I let people lead. It's polite.",
      'lead-looks-rented': 'That lead looks rented.',
      'winning-is-temporary': "You're winning. It's temporary.",
      'shame-if-i-took-it': "Nice lead. It'd be a shame if I took it.",
      'dont-spend-that-lead': "Don't spend that lead all in one place.",
      'comeback-loading': 'My comeback is just finding its shoes.',
    },
  },
  {
    when: ['way-behind', 'i-have-turns-left'],
    lines: {
      'right-where-you-want-me': "I've got you right where you want me.",
      'part-of-the-plan': 'This is all part of the plan. Probably.',
      'funnier-the-fall': 'The bigger the lead, the funnier the fall.',
      'behind-on-skill-alone': "I'm this far behind on skill alone.",
      'emotionally-no': "Statistically, I'm doomed. Emotionally, no.",
    },
  },
  {
    when: ['neck-and-neck'],
    lines: {
      'one-of-us-should-panic': 'Too close. One of us should panic. You.',
      'close-lets-fix-that': "This is close. Let's fix that.",
      'hate-that-for-us': "We're basically tied. I hate that for us.",
      'feel-you-breathing': "Back up. You're wrinkling my scorecard.",
    },
  },
  {
    when: ['their-last-chance'],
    lines: {
      'done-dont-choke': "I'm done. You're on. Don't choke.",
      'one-turn-left-weird': 'One turn left. Make it weird.',
      'scorecard-closed-sweat': "My scorecard's closed. Sweat a little.",
      'big-chance-to-blow-it': 'This is it. Your big chance to blow it.',
    },
  },
  {
    when: ['they-need-a-miracle'],
    lines: {
      'need-a-miracle': 'You need a miracle. I checked.',
      'one-turn-bring-a-ladder': 'One turn left. Bring a ladder.',
    },
  },
  {
    when: ['good-score', 'they-cant-punch'],
    lines: {
      'id-duck-but': "I'd duck, but you can't afford a punch.",
      'peeked-at-your-tokens': 'I peeked at your tokens. Yikes.',
    },
  },
  {
    when: ['good-score', 'they-can-punch'],
    lines: {
      'punchable-face': 'That score has a very punchable face.',
      'youll-miss': "You'll want to punch that. You'll miss.",
    },
  },
  {
    when: ['i-owe-a-punch', 'i-have-turns-left'],
    lines: {
      'punch-with-interest': 'I owe you a Sucker Punch. Plus interest.',
      'i-keep-notes': 'Your punch is in my notes. Underlined.',
      'fist-remembers-you': 'My fist remembers that punch.',
    },
  },
  {
    when: ['token-rich'],
    lines: {
      'tokens-discussing-you': 'My tokens and I were just discussing you.',
      'rich-and-a-sucker': "I'm rich. You're a Sucker. Life's good.",
    },
  },

  // ----------------------------------------------------------- My punches
  {
    when: ['punch-landed'],
    lines: {
      'sucker-punched': 'You just got Sucker Punched.',
      'back-to-dice': 'Back to the dice, Sucker.',
      'why-they-call-it': "That's why they call it a Sucker Punch.",
      'do-it-again-slower': "Do that turn again. I wasn't watching.",
      'right-in-the-scorecard': 'Bam. Right in the scorecard.',
      'walk-it-off': 'Walk it off, Sucker.',
      'hear-your-turn-breaking': 'Hear that? That was your turn breaking.',
      'dont-get-up': "Don't get up. Actually, do. Reroll.",
      'fist-sends-regards': 'My fist sends its regards.',
      'were-you-using-that': 'Oh, were you using that turn?',
      'pressed-undo': 'I pressed undo. On you.',
      'landed-so-nicely': "I'd apologize, but it landed so nicely.",
      'thats-why-you-duck': "And that's why you duck.",
    },
  },
  {
    when: ['punch-landed', 'punched-points'],
    lines: {
      'score-deleted': 'Score deleted. Sucker detected.',
      'better-before-punch': 'That score looked better before I punched it.',
      'fixed-your-scorecard': "I fixed your scorecard. You're welcome.",
      'knock-knock': "Knock knock. Who's there? Not your score.",
      'mean-something': 'Did that score mean something to you?',
      'grudges-are-forever': 'Points are temporary. Grudges are forever.',
      'score-and-feelings': 'I came for your score. And your feelings.',
    },
  },
  {
    when: ['punch-landed', 'punched-25-or-more'],
    lines: {
      'beautiful-score-was': 'It was a beautiful score. Was.',
      'so-proud-of-that-one': 'You were so proud of that one, too.',
      'too-good-for-you': 'That score was too good for you.',
    },
  },
  {
    when: ['punch-landed', 'punched-a-sucker'],
    lines: {
      'punched-a-sucker-twice': 'I just punched a Sucker. And a Sucker.',
      'what-sucker': "What Sucker? I don't see a Sucker.",
    },
  },
  {
    when: ['punch-landed', 'punched-a-zero'],
    lines: {
      'punched-your-zero': 'I punched your zero. Out of pity.',
      'take-another-shot': 'Take another shot. That hurt to watch.',
    },
  },
  {
    when: ['punch-landed', 'landed-at-20-or-less'],
    lines: {
      'not-supposed-to-land': 'That was never supposed to land. Sorry!',
      'bad-odds-good-aim': 'Bad odds. Good aim.',
    },
  },
  {
    when: ['punch-landed', 'landed-counterpunch'],
    lines: {
      'you-missed-i-didnt': "You missed. I didn't.",
      'what-you-get-for-missing': 'You threw one. I returned it. Politely.',
    },
  },
  {
    when: ['punch-landed', 'landed-revenge-punch'],
    lines: {
      'thats-for-last-time': "That's for last time.",
      'revenge-at-a-discount': 'Revenge is best served at a discount.',
    },
  },
  {
    when: ['punch-missed', 'i-can-punch-again'],
    lines: {
      'next-one-lands': 'Next one lands. Probably.',
      'duck-again': 'Duck again. I dare you.',
    },
  },
  {
    when: ['punch-missed'],
    lines: {
      'disrespect-didnt': "The punch missed. The disrespect didn't.",
      'warning-punch': 'That was a warning punch.',
      'checking-reflexes': 'I was checking your reflexes.',
      'beat-without-it': "Fine. I'll beat you without it.",
      'missed-on-purpose': 'I missed on purpose. You looked fragile.',
      'you-flinched': 'Your scorecard flinched, though.',
      'fist-slipped': 'My fist slipped.',
      'hit-the-table': 'I hit the table. The table had it coming.',
      'harder-than-it-looks': 'Okay, punching is harder than it looks.',
      'you-moved': "You moved. That's cheating.",
      'fist-and-i': 'My fist and I need to talk.',
    },
  },
  {
    when: ['punch-missed', 'punched-points'],
    lines: {
      'silly-little-score': 'Fine. Keep your silly little score.',
    },
  },
  {
    when: ['punch-missed', 'missed-at-60-or-more'],
    lines: {
      'odds-are-traitors': 'The odds were with me. Traitors.',
      'die-lied-to-me': 'That die lied right to my face.',
    },
  },
  {
    when: ['punch-missed', 'missed-at-20-or-less'],
    lines: {
      'still-fun': 'That was never going to land. Still fun.',
      'low-odds-high-hopes': 'The odds said no. So did my fist.',
    },
  },
  // ------------------------------------------------- Their punch hit my turn
  {
    when: ['punched'],
    lines: {
      'oh-its-on': 'Oh, it is ON.',
      rude: 'RUDE.',
      'cheap-shot': "I'm writing your fist a one-star review.",
      'ow-how-dare-you': 'OW. Also, how dare you.',
      'minding-its-own-business': 'My turn was minding its own business!',
      'who-raised-you': 'Who trained you? Raccoons?',
      'up-at-your-birthday': "I'm bringing this up at your birthday.",
      'hit-like-a-sucker': 'You hit like a Sucker.',
      'was-using-that-turn': 'Excuse me, I was USING that turn.',
      'hope-you-stub-your-toe': 'I hope you stub your toe. Twice.',
      'warm-pillow': 'May your pillow be warm on both sides.',
      'wet-socks': 'May your socks always be slightly wet.',
      'bad-wheel': 'May every cart you push have a bad wheel.',
      'ice-cream-soup': 'May your ice cream always be soup.',
      'phone-at-forty': 'I hope your phone dies at 40 percent.',
      'violence-in-my-game': 'Violence? In my dice game?',
      'call-a-referee': 'Somebody call a referee!',
      'therapist-will-hear': 'My therapist is going to hear about you.',
      'going-to-let-you-win': 'And I was going to let you win.',
      'im-fine': "I'm fine. This is my fine face.",
      'no-more-nice-me': "That's it. No more nice me.",
      'close-to-liking-you': 'I was THIS close to liking you.',
      'friends-five-seconds-ago': 'We were friends five seconds ago.',
      'love-rolling-dice': "Joke's on you. I LOVE rolling dice.",
      'angry-me-rolls-better': 'Angry me rolls better, by the way.',
      'hands-to-yourself': 'Fists to yourself!',
      'pet-dogs-with-that-fist': 'You pet dogs with that fist?',
      'hit-harder-by-kittens': "I've been hit harder by kittens.",
      'something-in-my-eye': "Didn't hurt. Something's in my eye.",
      'rolling-out-of-spite': "I'm rolling this next one out of spite.",
      'where-your-scorecard-lives': "I'm sending a strongly worded letter.",
      boo: 'Boo. BOOOOO.',
      'honk-at-ducklings': "You'd honk at ducklings, wouldn't you?",
      'feelings-right-there': 'My feelings were sitting RIGHT THERE.',
      'villain-behavior': 'Villain behavior.',
      'villain-origin-story': 'Great, now I need a cape and a lair.',
      'off-the-nice-list': "You're off my nice list. In pen.",
      'just-said-hi': "You could've just said hi.",
      'some-people-send-flowers': 'Wow. Some people send flowers.',
      'go-to-your-room': 'Go to your room.',
      'this-turn-loudly': "Fine. But I'm doing this turn LOUDLY.",
      'together-at-lunch': "We're not sitting together at lunch.",
      'return-this-punch': "I'd like to return this punch. No receipt.",
      'uninvited-from-everything': "You're uninvited from everything.",
      'kindergarten-teacher': 'Somewhere, your kindergarten teacher sighed.',
      'telling-on-you': "I'm telling on you.",
      'powerful-enemy': 'You made a powerful enemy today.',
      'the-audacity': 'The AUDACITY.',
      'practice-on-pillows': 'Cute punch. Did you practice on pillows?',
      'dice-are-furious': "I'm not angry. My dice are furious, though.",
      'lost-respect-for-your-fist': "I've lost all respect for your fist.",
    },
  },
  {
    when: ['punched', 'lost-points'],
    lines: {
      'liked-that-score': 'I LIKED that score.',
      'put-my-points-back': 'Put my points back.',
      'score-going-places': 'That score was going places.',
      'score-it-again': "I'll just score it again. Watch me.",
      'moment-of-silence': 'A moment of silence for my score.',
      'jealous-of-my-points': "You're just jealous of my points.",
      'barely-knew-those-points': 'I barely got to know those points.',
      'those-were-my-points': 'Those were mine. I counted them.',
      'take-it-back': 'Take it back. TAKE IT BACK.',
    },
  },
  {
    when: ['punched', 'lost-25-or-more'],
    lines: {
      'that-was-art': 'That was ART, you vandal.',
      'so-proud-of-it': 'I was so proud of that one.',
      'took-a-screenshot': 'I took a screenshot. It still counts.',
      'whole-personality': 'That turn was my whole personality.',
      'id-call-that-robbery': "Officer, that's the one. That's the fist.",
      'say-nice-turn': `You couldn't just say "nice turn"?`,
    },
  },
  {
    when: ['punched', 'lost-a-sucker'],
    lines: {
      'that-was-my-sucker': 'That was my SUCKER!',
      'five-of-a-kind-punched': 'Five of a kind. FIVE. And you punched it.',
      'beautiful-sucker-animal': 'My beautiful Sucker. You animal.',
      'never-forgive-you': "I'd already named that Sucker. Gerald.",
      'roll-another-sucker': "Fine. I'll roll another Sucker.",
      'any-other-turn': 'Any other turn. ANY other turn!',
      'done-screaming': "I wasn't even done screaming about it.",
      'sucker-whole-future': 'That Sucker had big plans this weekend.',
      'do-you-have-a-heart': 'Fifty points! Do you even HAVE a heart?',
    },
  },
  {
    when: ['punched', 'lost-a-sucker', 'i-can-get-even'],
    lines: {
      'next-sucker-is-mine': 'The next Sucker you roll is MINE.',
    },
  },
  {
    when: ['punched', 'lost-a-large-straight'],
    lines: {
      'four-furious': 'One, two, three, four, FURIOUS.',
      'broke-my-straight': 'You broke my straight. You broke ME.',
      'cut-in-line': 'Five in a row, and you had to cut in line.',
      'they-looked-happy': 'My large straight is now a small puddle.',
    },
  },
  {
    when: ['punched', 'lost-a-full-house'],
    lines: {
      'hole-in-my-house': 'You punched a hole in my full house.',
      'evicted-my-house': 'You just evicted my entire full house.',
      'vacant-lot': 'My full house is now a vacant lot.',
    },
  },
  {
    when: ['punched', 'lost-my-bonus'],
    lines: {
      'not-the-thirty-five': 'Not the thirty-five. NOT the thirty-five!',
      'my-bonus': 'My bonus! You punched my BONUS!',
      'did-math-for-that': 'I did MATH for that bonus.',
    },
  },
  {
    when: ['punched', 'lost-a-zero'],
    lines: {
      'paid-to-delete-a-zero': 'You paid to delete my zero. Thanks!',
      'that-was-a-zero-genius': 'That was a zero, genius.',
      'free-do-over': "A free do-over? You shouldn't have.",
      'fixed-my-worst-turn': 'You fixed my worst turn. Bold strategy.',
      'swung-at-nothing': 'You swung at nothing. And hit it.',
    },
  },
  {
    when: ['punched', 'lost-a-sucker-deal'],
    lines: {
      'kept-the-token': 'I kept the token, by the way.',
      'token-and-a-new-turn': 'A free token AND a new turn? Thanks!',
    },
  },
  {
    when: ['punched', 'hit-at-20-or-less'],
    lines: {
      'no-business-landing': 'You had NO business landing that.',
      'say-it-was-luck': 'Say it was luck. SAY it.',
      'math-lied': 'The math said I was safe. The math LIED.',
      'beat-the-odds-to-be-mean': 'You beat the odds just to be mean?',
    },
  },
  {
    when: ['punched', 'hit-at-60-or-more'],
    lines: {
      'toddler-lands-that': 'With those odds, a toddler lands that.',
      'great-odds-so-brave': 'Ooh, great odds. So brave.',
    },
  },
  {
    when: ['punched', 'hit-by-counterpunch'],
    lines: {
      'i-swing-i-miss': 'I swing, I miss, and you do THIS?',
      'decency-to-miss': 'I had the decency to miss.',
      'at-a-discount': 'You hit me at a DISCOUNT?',
    },
  },
  {
    when: ['punched', 'hit-by-revenge-punch'],
    lines: {
      'had-that-coming-still': "Okay, that's fair. STILL.",
      'my-good-eye': 'An eye for an eye? That was my GOOD eye.',
      'couldnt-let-it-go': "You just couldn't let it go, could you?",
    },
  },
  {
    when: ['punched', 'punched-again'],
    lines: {
      again: 'AGAIN?! You punched me AGAIN?!',
      'other-hobbies': 'Do you have any other hobbies?',
      'not-a-punching-bag': "I'm not a punching bag. Common mistake.",
      'what-did-i-do': "What did I ever do to you? Don't answer.",
      'doing-this-every-turn': 'Are we doing this EVERY turn?',
    },
  },
  {
    when: ['punched', 'was-losing-anyway'],
    lines: {
      'losing-just-fine': 'I was losing just fine without your help.',
      'winning-why-punch': "You're WINNING. Why are you punching me?",
      'kicked-while-down': 'I was already down. Who punches DOWN?',
    },
  },
  {
    when: ['punched', 'still-winning'],
    lines: {
      'still-winning-sucker': "Ow. Anyway, how's second place?",
      'nice-punch-still-losing': "Nice punch. You're still losing.",
      'missed-my-lead': 'You punched my turn and missed my lead.',
      'fair-or-with-a-punch': "Can't beat me fair OR with a punch.",
      'somebodys-scared': "Somebody's scared of me.",
    },
  },
  {
    when: ['punched', 'lost-the-lead'],
    lines: {
      'passed-you-so-you-punched': 'I passed you, so you punched me. Mature.',
      'touch-nothing': 'Enjoy first place. Touch nothing.',
      'stole-my-lead': 'That was my LEAD, you thief.',
      'first-for-five-minutes': 'Let me have first place for FIVE minutes.',
    },
  },
  {
    when: ['punched', 'punched-my-last-box'],
    lines: {
      'on-my-last-turn': 'On my LAST turn?! Who DOES that?',
      'put-the-dice-away': "I was DONE. I'd already put the dice away.",
    },
  },
  {
    when: ['punched', 'they-cant-afford-another'],
    lines: {
      'cant-afford-another': "You can't afford another one. I checked.",
      'round-two-shame': 'Not enough tokens for round two? Shame.',
    },
  },
  {
    when: ['punched', 'they-spent-their-last-token'],
    lines: {
      'broke-and-mean': "Now you're broke AND mean.",
      'last-token-on-me': 'Your last token, on ME? I feel special.',
    },
  },
  {
    when: ['punched', 'i-can-get-even'],
    lines: {
      'next-turn-is-mine': "I'm about to be a very petty person.",
      'revenge-is-on-sale': "Revenge punches are on sale. I'm buying.",
      'grudge-i-can-afford': "I've got a grudge, and I can afford it.",
      'score-big-i-dare-you': 'Score big next turn. I dare you.',
      'enjoy-your-next-turn': 'Enjoy your next turn. Briefly.',
      'fist-cleared-its-schedule': 'My fist just cleared its schedule.',
    },
  },
  {
    when: ['punched', 'i-cant-get-even'],
    lines: {
      'do-you-take-iou': "I can't afford revenge. Do you take IOUs?",
      'wallet-says-no': "I'd hit back, but my wallet says no.",
    },
  },
  {
    when: ['punched', 'they-gloated'],
    lines: {
      'punch-and-a-speech': 'Wow. A punch AND a speech.',
      'youve-got-jokes': "Oh, and now you've got JOKES?",
      'fist-pick-that-line': 'Did your fist pick that line, too?',
      'parking-tickets': "I've read nicer things on parking tickets.",
      'big-talk': 'Big talk from somebody who has to punch.',
      'punch-was-better-written': 'The punch was better written.',
    },
  },
  {
    when: ['punched', 'i-tempted-them'],
    lines: {
      'my-big-mouth': 'Me and my big mouth.',
      'walked-right-into-that': "I walked right into that, didn't I?",
      'was-being-sarcastic': 'I was being SARCASTIC.',
      'stop-talking': 'Note to self: stop talking.',
    },
  },

  // ------------------------------------------ My turn after a punched one
  {
    when: ['replayed-a-punch', 'replay-beat-it'],
    lines: {
      'punch-made-it-better': 'Your punch made it BETTER. Thanks!',
      'best-punch-i-ever-took': 'Best punch I ever took.',
      'punch-was-a-gift': 'Your punch works better than coffee.',
      'thank-you-card': "I'm sending your fist a thank-you card.",
      'left-the-last-one-alone': "You should've left the last one alone.",
      'fist-on-my-team': 'Your fist is on MY team now.',
    },
  },
  {
    when: ['replayed-a-punch', 'replay-fell-short'],
    lines: {
      'had-more-before': 'I had MORE before you showed up.',
      'last-one-was-better': 'The last one was better. You ruined it.',
      'happy-now': 'Happy now? Look what you made me score.',
      'want-my-old-turn-back': 'This turn is a cheap knockoff. Your fault.',
      'fist-owes-an-apology': 'Your fist owes my scorecard an apology.',
      'punched-the-talent-out': 'You punched the talent right out of me.',
    },
  },
  {
    when: ['replayed-a-punch', 'replay-sucker-again'],
    lines: {
      'made-another-sucker': 'You punched my Sucker. I made another.',
      'only-had-one-sucker': 'Did you think I only had one Sucker?',
    },
  },
  {
    when: ['replayed-a-punch', 'replay-sucker-again', 'they-can-punch'],
    lines: {
      'punch-that-one-too': "Punch that one, too. I'll make more.",
    },
  },
] as const satisfies readonly LineGroup[];

type KeysOf<Lines> = Lines extends unknown ? keyof Lines : never;

export type TauntId = KeysOf<(typeof groups)[number]['lines']>;
export type Taunt = { id: TauntId; text: string; when: readonly TauntFact[] };

export const taunts: readonly Taunt[] = (groups as readonly LineGroup[]).flatMap(({ lines, when }) =>
  Object.entries(lines).map(([id, text]) => ({ id: id as TauntId, text, when })),
);

const tauntsById = new Map<string, Taunt>(taunts.map((taunt) => [taunt.id, taunt]));

const playScenarios: ReadonlySet<TauntFact> = new Set([
  'four-kind',
  'full-house',
  'punch-landed',
  'punch-missed',
  'punched',
  'scratch',
  'straight',
  'sucker-roll',
] satisfies Exclude<TauntScenario, 'base'>[]);

// The server's check. It only turns down a taunt about a different play: the
// finer facts choose what the app deals, and an older app that deals from an
// older list must still be able to send. A punched player gets one reply, so an
// ordinary taunt that arrives just after the punch must not use it up.
export function isTauntAvailableForScenario(tauntId: TauntId, scenario: TauntScenario) {
  const when = tauntsById.get(tauntId)?.when;
  if (!when || (scenario === 'punched' && !when.includes('punched'))) return false;
  return when.every((fact) => !playScenarios.has(fact) || fact === scenario);
}

// Whether a taunt about a turn invited the punch it got.
export function doesTauntInvitePunch(tauntId: TauntId) {
  return Boolean(tauntsById.get(tauntId)?.when.includes('they-can-punch'));
}

export function getTurnTauntScenario({
  category,
  dice,
  score,
  scratched,
}: {
  category: string;
  dice: readonly number[];
  score: number;
  scratched: boolean;
}): TauntScenario {
  if (scratched) {
    return 'scratch';
  }
  if (dice.length === 5 && dice.every((die) => die === dice[0])) {
    return 'sucker-roll';
  }
  if (category === 'largeStraight' && score > 0) {
    return 'straight';
  }
  if (category === 'fullHouse' && score > 0) {
    return 'full-house';
  }
  if (category === 'fourOfAKind' && score > 0) {
    return 'four-kind';
  }
  return 'base';
}

export function isTauntId(value: unknown): value is TauntId {
  return typeof value === 'string' && tauntsById.has(value);
}

export function getTauntText(tauntId: TauntId) {
  return tauntsById.get(tauntId)?.text ?? '';
}
