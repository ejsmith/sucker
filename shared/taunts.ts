// Every message a player can be offered during a game: after finishing a turn,
// or after throwing a Sucker Punch.
//
// Each group lists the facts that must all be true before its lines are dealt.
// "I" is the player sending the taunt and "they" is the opponent who reads it.
// src/game/lineFacts.ts works the facts out from the game and the play.
//
// Adding or changing a line:
// - It must hold every time its group's facts do. Need more to be true? Add a fact.
// - Keep it to 45 characters, so it fits its button in the picker.
// - Clean enough for the age rating: no swearing, gambling, or cruelty.
// - Never remove an id. Old games still show it and older apps may still send
//   it. Add 'retired' to stop dealing it.
//
// This file imports nothing, so the Edge Function can share it as is.

// The play a taunt answers, as saved with it.
export type TauntScenario =
  'base' | 'four-kind' | 'full-house' | 'punch-landed' | 'punch-missed' | 'scratch' | 'straight' | 'sucker-roll';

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
  | 'missed-at-20-or-less';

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
      'in-your-head': "I'm in your head. It's roomy.",
      'you-look-nervous': 'You look nervous. Good.',
      'all-day-problems': "I've got all day. You've got problems.",
      'read-this-slowly': 'Read this slowly: Suck-er.',
      'grandma-rolls-better': 'My grandma rolls better than you. Asleep.',
      'confidence-looks-weird': 'Careful. Confidence looks weird on you.',
      'named-a-die-after-you': 'I named a die after you. It never shows up.',
      'favorite-to-annoy': "You're my favorite person to annoy.",
      'adorable-strategy': 'Your strategy is adorable. What is it?',
      'relax-your-shoulders': "Relax your shoulders. No, that's worse.",
      'practiced-in-mirror': 'I practiced this insult in the mirror.',
      'going-to-be-nice': 'I was going to be nice. It passed.',
      'dice-trust-issues': 'Your dice have trust issues. I get it.',
      'trash-talk-barely': 'I talk trash better than I roll. Barely.',
      'hate-you-winning': "I'm not competitive. I just hate you winning.",
      'in-my-voice': "You're reading this in my voice, aren't you?",
      'had-a-meaner-one': "I had a meaner one. You're welcome.",
      'roses-are-red': "Roses are red. You're a Sucker.",
      'still-be-friends': 'We can still be friends. Not today.',
      'trash-talk-my-mom': "Don't worry, I'd trash talk my own mom.",
      'nobody-asked': "Nobody asked, but I'm amazing.",
      'chaos-and-excuses': 'I bring the chaos. You bring the excuses.',
      'about-to-be-salty': "Drink some water. You're about to be salty.",
      'sorry-in-advance': 'Sorry in advance. Not sorry afterward.',
      'clap-or-cry': 'Please clap. Or cry. I accept both.',
      'youd-get-lonely': "I'd stop, but you'd get lonely.",
      'your-misery': 'My mood depends entirely on your misery.',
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
      'somebodys-watching': "Roll like somebody's watching. I am.",
      'pre-unimpressed': "Whatever you roll, I'm unimpressed.",
      'mess-this-up': "Let's see you mess this up.",
      'ill-wait-cry-first': "I'll wait. Cry first if you need to.",
      'roll-the-good-numbers': 'Try rolling the good numbers.',
      'smell-fear': 'The dice can smell fear, you know.',
      'tick-tock': 'Tick tock, Sucker.',
      'dice-are-the-cubes': 'Your turn. The dice are the cubes.',
      'shake-harder': 'Shake harder. Maybe points will fall out.',
      'surprise-me': 'Go on. Surprise me. For once.',
      'beg-a-little': 'Blow on the dice. Beg a little.',
      'quick-and-sad': 'This should be quick. And sad.',
      'they-dont-bite': "Pick up the dice. They don't bite. I do.",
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
      'you-missed-me': 'Be honest. You missed me.',
    },
  },
  {
    when: ['good-play'],
    lines: {
      'who-is-sucker': "Who's the Sucker now?",
      'easy-its-a-curse': "I make this look easy. It's a curse.",
      'somebody-stop-me': 'Somebody stop me. Not you, obviously.',
      'id-go-easy': "I'd go easy on you, but this is fun.",
      'screenshot-it': "Screenshot it. It'll last longer.",
      'did-that-hurt': 'Did that hurt? It looked like it hurt.',
      'for-you-with-love': 'That was for you. With love.',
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
      'stare-at-it': 'Go ahead, stare at it. I did.',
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
      'boring-points': 'Boring? Maybe. Points? Yes.',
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
      'saving-the-good-one': "I've got better. I'm saving it.",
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
      'zero-regrets': 'Zero points. Zero regrets.',
      'saw-nothing': 'You saw nothing.',
      'still-me': "Don't get excited. I'm still me.",
      'spotting-you-a-few': "I'm spotting you a few. You'll need them.",
      'laugh-ill-remember': "Go ahead, laugh. I'll remember it.",
      'perfect-zero': 'A perfect zero. Emphasis on perfect.',
      'congrats-on-my-zero': 'Congrats on my zero.',
      'screenshot-and-were-done': "If you screenshot that, we're done.",
      'wont-happen-again': "Take a good look. It won't happen again.",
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
      'one-of-a-kind': 'Five of a kind. One of a kind.',
      'say-the-name': 'Say the name of the game. Say it.',
      'dice-voted': 'The dice took a vote. Unanimous.',
      'five-friends': "I'd like you to meet my five friends.",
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
      'four-hate-you': 'Four of a kind, and they all hate you.',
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
      'worth-every-token': 'Worth every token.',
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
      'keep-up': 'Keep up, Sucker.',
      'gap-isnt-closing-itself': "The gap isn't closing itself, you know.",
    },
  },
  {
    when: ['ahead'],
    lines: {
      'great-for-second': "You're doing great. For second.",
      'objects-in-mirror': 'Objects in my mirror are losing.',
      'plan-isnt-working': "Psst. Your plan isn't working.",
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
      'left-handed': 'Should I start rolling left-handed?',
      'directions-to-my-score': 'Do you want directions to my score?',
      'score-is-mean': "I'd read you the score, but it's mean.",
      'too-far-back-to-wave': "I'd wave, but you're too far back.",
      'racing-myself': "At this point, I'm racing myself.",
    },
  },
  {
    when: ['behind', 'i-have-turns-left'],
    lines: {
      'look-behind-you': 'Look behind you. Boo.',
      'enjoy-the-lead': "Enjoy the lead. I'm coming for it.",
      'let-people-lead': "I let people lead. It's polite.",
      'lead-looks-rented': 'That lead looks rented.',
      'winning-is-temporary': "You're winning. It's temporary.",
      'shame-if-i-took-it': "Nice lead. It'd be a shame if I took it.",
      'dont-spend-that-lead': "Don't spend that lead all in one place.",
      'comeback-loading': 'Comeback loading. Please hold.',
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
      'feel-you-breathing': 'I can feel you breathing. Stop it.',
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
      'punch-with-interest': 'I owe you a punch. With interest.',
      'i-keep-notes': 'Your punch is in my notes. Underlined.',
      'fist-remembers-you': 'My fist remembers you.',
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
      'do-it-again-slower': 'Do it again. Slower, so I can watch.',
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
      'what-you-get-for-missing': "That's what you get for missing.",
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
      'you-flinched': 'You flinched, though.',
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
      'low-odds-high-hopes': 'Low odds. High hopes. Worth it.',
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
  'scratch',
  'straight',
  'sucker-roll',
] satisfies Exclude<TauntScenario, 'base'>[]);

// The server's check. It only turns down a taunt about a different play: the
// finer facts choose what the app deals, and an older app that deals from an
// older list must still be able to send.
export function isTauntAvailableForScenario(tauntId: TauntId, scenario: TauntScenario) {
  return Boolean(tauntsById.get(tauntId)?.when.every((fact) => !playScenarios.has(fact) || fact === scenario));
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
