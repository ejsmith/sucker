// Every last word a player can be offered after a played-out game.
//
// Each group lists the facts that must all be true before its lines are dealt.
// "I" is the player speaking and "they" is the opponent who reads the line.
// src/game/lineFacts.ts works the facts out from the finished game.
//
// Adding or changing a line:
// - It must hold every time its group's facts do. Need more to be true? Add a fact.
// - It must read as the winner's or the loser's line on its own.
// - Keep it to 36 characters, so it fits one row of the Game Over panel.
// - Cocky, sarcastic, and petty. Mock the rolls, the score, and the ego, not the
//   person's looks, age, family, or smarts.
// - Clean enough for a 4+ age rating: no swearing, gambling, or cruelty.
// - It also arrives as a push from a stranger, with nothing around it. It can't
//   sound like flirting, watching them, or a threat outside the game.
// - Never remove an id. Old games still show it and older apps may still send
//   it. Add 'retired' to stop dealing it. New text shows in old games too, so
//   once a store release has a line, retire it instead of changing the joke.
//
// This file imports nothing, so the Edge Function can share it as is.

// What a loser's line is about, so the winner can be dealt an answer to it.
export type PartingShotTheme = 'excuse' | 'foul' | 'luck' | 'rematch' | 'threat';

export type PartingShotFact =
  | 'won'
  | 'lost'
  | 'tied'
  // Never true.
  | 'retired'
  // The margin.
  | 'by-one'
  | 'by-5-or-less'
  | 'by-30-or-more'
  | 'by-75-or-more'
  // The final scorecards.
  | 'i-scored-300'
  | 'they-scored-300'
  | 'i-scored-sucker'
  | 'they-scored-sucker'
  | 'i-zeroed-sucker'
  | 'they-zeroed-sucker'
  | 'i-had-no-zeros'
  | 'i-had-4-zeros'
  | 'they-had-4-zeros'
  // Take away the winner's Sucker, or upper bonus, and they would have lost.
  | 'sucker-decided-it'
  | 'bonus-decided-it'
  // Tokens at the end: 5 or more left, or none.
  | 'i-had-tokens-left'
  | 'they-had-tokens-left'
  | 'i-was-broke'
  | 'they-were-broke'
  // From the recap, so only once it has loaded.
  | 'i-never-punched'
  | 'they-never-punched'
  | 'nobody-punched'
  | 'lead-changed-4-times'
  | 'i-gained-rating'
  | 'i-lost-rating'
  | 'winner-owns-loser'
  // A feat or defeat this game earned, by its key in shared/feats.ts.
  | `i:${string}`
  | `they:${string}`
  // The conversation.
  | 'speaking-first'
  | 'replying'
  | `they-said:${PartingShotTheme}`;

type LineGroup = {
  when: readonly PartingShotFact[];
  about?: PartingShotTheme;
  lines: Readonly<Record<string, string>>;
};

const groups = [
  // ---------------------------------------------------------------- I won
  {
    when: ['won'],
    lines: {
      'named-after-you': 'They named this game after you.',
      'cant-mulligan': "You can't Mulligan this one.",
      scoreboard: 'Scoreboard, Sucker.',
      'every-game-needs-a-sucker': 'Every game needs a Sucker. Thanks!',
      'fought-hard': "You fought hard. It didn't help.",
      'nice-try': 'Nice try. Well, a try.',
      'ring-the-bell-youre-done': "Ring the bell. You're done.",
      'signed-scorecard': 'Want a signed copy of my scorecard?',
      'read-and-weep': 'Read it and weep, Sucker.',
      'same-loss-tomorrow': 'Same loss tomorrow, Sucker?',
      'highlight-reel': "That's going in my highlight reel.",
      'rematch-or-tissue': 'Rematch or tissue? Your call.',
      'lost-so-cutely': 'Even my houseplants know I won.',
      'good-game-for-me': 'Good game. For me.',
      'second-of-two': 'You got second! Out of two!',
      'going-on-the-fridge': "This one's going on the fridge.",
      'unbearable-about-this': "I'll be unbearable about this.",
      'hold-your-applause': 'I won. Please hold your applause.',
      'be-gloating': "If you need me, I'll be gloating.",
      'i-won-you-helped': 'I won. You helped.',
      'game-i-won': "It's only a game. A game I won.",
      'bold-strategy': 'Bold strategy, losing.',
      'feel-great': "I'd feel bad, but I feel great.",
      'checked-twice': 'I checked twice. You still lost.',
      'view-from-there': "How's the view from second?",
      'condolences-ego': 'My condolences to your ego.',
      'take-the-l': "Take the L. It's yours. Keep it.",
      'little-dance': 'I did a little dance. You missed it.',
      'victory-lap': 'My victory lap may take a while.',
      'participation-noted': 'Your participation has been noted.',
      'losing-looks-natural': 'Losing looks natural on you.',
      'favorite-part': 'Can you lose that again? I blinked.',
      'deep-breaths': 'Deep breaths, Sucker.',
      'cry-elsewhere': "Don't cry on the dice. They're mine.",
      'came-rolled-won': 'You showed up. You rolled. I won.',
      'loser-does-dishes': "You're on dishes. Winner's rules.",
      'tiny-violin': "Hear that tiny violin? It's for you.",
      'study-my-scorecard': 'Study my scorecard. Take notes.',
      'tell-who-beat-you': 'Go on. Tell everyone who beat you.',
      'thank-the-dice': "I'd like to thank your dice.",
      'officially-suckered': 'Congratulations. You got Suckered.',
      'need-winning-explained': 'Need me to explain winning?',
      'hand-it-over': 'Your dignity, please. Hand it over.',
      'parade-guest': 'Thanks for coming to my parade.',
      'you-may-now-pout': 'I win. You may now pout.',
      'somebody-had-to-lose': 'Somebody had to lose. You nailed it.',
      'losing-to-me-is-an-honor': 'Losing to me is an honor. Enjoy it.',
      'accept-your-surrender': 'My dice and I accept your surrender.',
      'goes-in-the-group-chat': 'This win goes in the group chat.',
      'offer-tips': "I'd offer tips, but I like winning.",
      'dont-be-sad': "Don't be sad. Be better.",
      'lost-with-style': "You lost like you'd rehearsed it.",
      'get-me-next-time': "You'll get me next time. You won't.",
    },
  },
  {
    when: ['won', 'retired'],
    lines: {
      'could-win-asleep': "I could've won this one asleep.",
      'tell-them': "Tell them you let me win. I'll nod.",
      'more-extra-rolls': "Should've bought more Extra Rolls.",
      'all-those-tokens': 'All those tokens, and for what?',
      'do-it-again': 'That was cute. Do it again.',
      'same-time-tomorrow': 'Same time tomorrow, Sucker?',
      'ring-the-bell': "Ring the bell. It's over.",
      'born-every-game': "There's a Sucker born every game.",
    },
  },
  {
    when: ['won', 'by-5-or-less'],
    lines: {
      'close-still-lost': 'You were so close. I was closer.',
      'gorgeous-hair': 'By a hair. A gorgeous hair.',
      horseshoes: 'You almost won. Tell the grandkids.',
      'replaying-in-bed': "You'll be up at 3 a.m. over this.",
      'never-worried': 'I was never worried. (I was.)',
    },
  },
  {
    when: ['won', 'by-one'],
    lines: {
      'one-point-frame-it': "One point. ONE. I'm framing it.",
      'one-point-insufferable': "One point. I'm bragging for a year.",
      'lost-by-a-pip': 'You lost by one tiny dot.',
    },
  },
  {
    when: ['won', 'by-30-or-more', 'i:wire_to_wire'],
    lines: {
      'waited-for-you-to-start': 'I kept waiting for you to start.',
      'was-someone-playing': 'Was somebody playing against me?',
      'told-competition': "I was told there'd be competition.",
      'won-half-asleep': 'I won that one half asleep.',
      'barely-needed-dice': 'I barely even needed the dice.',
      'winning-so-easy': 'I made a sandwich and still won.',
    },
  },
  {
    when: ['won', 'by-30-or-more'],
    lines: {
      'dice-felt-bad': 'Even the dice felt bad for you.',
      'blink-twice': 'Blink twice if you were trying.',
      'my-tutorial': 'Thanks for playing my tutorial.',
      'read-the-rules': 'Did you read the rules? Any of them?',
      'made-a-point': "I've seen speed bumps fight harder.",
      'what-you-did-wrong': "Let's go over what you did wrong.",
      'say-it-slowly': 'I won by how much? Say it slowly.',
      'score-needs-a-hug': 'Your score needs a hug.',
    },
  },
  {
    when: ['won', 'by-75-or-more'],
    lines: {
      'seen-from-space': 'Your loss is visible from space.',
      'say-it-was-closer': "I'll tell people you came close.",
      'legally-a-robbery': 'Call the cops. I robbed you blind.',
      'bring-a-friend': 'Bring a friend next time.',
      'map-to-your-score': 'I need a map to find your score.',
      'cleanup-crew': 'Cleanup on aisle you.',
      'dice-turned-on': 'Were your dice even plugged in?',
    },
  },
  {
    when: ['won', 'i:walk_off'],
    lines: {
      'last-turn-last-laugh': 'Last turn. Last laugh.',
      'led-until-you-didnt': "You led right up until you didn't.",
      'you-had-it': 'I let you hold the win. Briefly.',
      'saved-for-drama': 'I saved it for the end. For drama.',
      'celebrated-too-soon': 'Did you celebrate already? Oh no.',
    },
  },
  {
    when: ['won', 'i:last_gasp'],
    lines: {
      'very-last-roll': 'I was one roll away from being you.',
      'down-to-one-roll': 'One roll left. One was plenty.',
    },
  },
  {
    when: ['won', 'i:comeback_kid'],
    lines: {
      'hundred-point-lead-had': 'You had a hundred-point lead. Had.',
      'hundred-up-still-lost': 'Up a hundred and you still lost?',
      'head-start': 'I spotted you 100. I still won.',
      'lead-looked-heavy': 'That lead looked heavy. I took it.',
      'who-loses-that-lead': 'Who loses THAT lead? Oh. You.',
    },
  },
  {
    when: ['won', 'i:wire_to_wire'],
    lines: {
      'happy-with-the-lead': 'The lead and I are happy together.',
      'never-checked-mirrors': 'I only saw you in my mirrors.',
    },
  },
  {
    when: ['won', 'i:buzzer_beater'],
    lines: {
      'at-the-buzzer': 'Sorry, did I interrupt your win?',
      'last-turn-talking': 'My last turn ruined your whole day.',
      'thought-you-had-me': 'Aww. You really thought you had me.',
    },
  },
  {
    when: ['won', 'they:glass_jaw'],
    lines: {
      'hows-the-jaw': 'Your scorecard needs a mouthguard.',
      'ice-that-scorecard': 'Put some ice on that scorecard.',
      'punched-folded': 'I punched. You folded.',
      'cant-take-a-punch': "You can't take a punch. Or two.",
    },
  },
  {
    when: ['won', 'i:flurry'],
    lines: {
      'great-punching-bag': 'Your scorecard was my punching bag.',
      'lost-count-of-punches': 'Punch, punch, punch, win.',
    },
  },
  {
    when: ['won', 'i:iron_chin'],
    lines: {
      'punches-tickled': 'Your punches tickled. Then I won.',
      'all-those-punches': 'All those punches. All that losing.',
      'punches-for-breakfast': 'I ate your punches for breakfast.',
    },
  },
  {
    when: ['won', 'they:whiff_city'],
    lines: {
      'didnt-have-to-duck': "Your punches missed. My win didn't.",
      'lovely-breeze': 'Your punches made a lovely breeze.',
      'swing-and-a-miss': 'You missed. You missed. You lost.',
    },
  },
  {
    when: ['won', 'they:cant_miss_missed'],
    lines: {
      'found-the-25': '75% to hit. You found the 25.',
      'thinking-about-75': 'Missed at 75%? That takes talent.',
    },
  },
  {
    when: ['won', 'i:one_inch_punch'],
    lines: {
      'ten-percent-problem': '10% chance. 100% your problem.',
      'ten-percent-love': 'That 10% punch sends its love.',
    },
  },
  {
    when: ['won', 'i:daylight_robbery'],
    lines: {
      'punched-your-sucker': 'I took your Sucker. Then the win.',
      'remember-your-sucker': 'Remember that Sucker you had?',
      'your-sucker-i-took-it': 'Nice Sucker. I punched it.',
    },
  },
  {
    when: ['won', 'they:boomerang'],
    lines: {
      'i-swung-better': 'You swung. I swung better.',
      'counterpunch-felt-amazing': 'Miss me? You did. Then you lost.',
    },
  },
  {
    when: ['won', 'i:thanks_i_needed_that'],
    lines: {
      'punched-into-better-score': 'You punched me into a better score.',
      'thanks-for-the-punch': 'My win. Assist: your fist.',
    },
  },
  {
    when: ['won', 'they:bought_a_goose_egg'],
    lines: {
      'receipt-for-that-zero': 'Did you get a receipt for that zero?',
      'priciest-zero': 'Nice zero. What did it cost you?',
    },
  },
  {
    when: ['won', 'they:money_pit'],
    lines: {
      'spent-all-that-to-lose': 'You spent all that to lose to me?',
      'big-spender': 'Big spender. Bigger loser.',
      'cant-buy-talent': "You can't buy talent. You tried.",
    },
  },
  {
    when: ['won', 'they-had-tokens-left'],
    lines: {
      'lost-with-tokens-left': 'You lost with tokens left. Why?',
      'died-rich': 'You finished rich. And second.',
      'take-tokens-with-you': "Can't take those tokens with you.",
      'token-retirement': 'Saving those tokens for retirement?',
      'tokens-work-if-used': 'Your tokens watched you lose.',
    },
  },
  {
    when: ['won', 'they-were-broke'],
    lines: {
      'broke-and-beaten': 'Out of tokens AND out of your depth.',
      'spent-it-lost-it': 'You spent it all on losing.',
    },
  },
  {
    when: ['won', 'i-was-broke'],
    lines: {
      'every-token-worth-it': 'Every token went to beating you.',
      'out-of-tokens-and-mercy': 'Broke, happy, and better than you.',
    },
  },
  {
    when: ['won', 'i:penny_pincher'],
    lines: {
      'beat-you-for-free': 'I beat you for free.',
      'not-worth-a-token': "You weren't worth a token.",
      'not-one-token': 'I won. My tokens had the day off.',
    },
  },
  {
    when: ['won', 'i:high_roller'],
    lines: {
      'best-tokens-spent': 'Best tokens I ever spent.',
      'money-well-spent': "Beating you isn't cheap. Worth it.",
    },
  },
  {
    when: ['won', 'i-zeroed-sucker'],
    lines: {
      'already-had-a-sucker': 'I already had a Sucker. You.',
    },
  },
  {
    when: ['won', 'they-zeroed-sucker'],
    lines: {
      'zeroed-sucker-in-sucker': 'Sucker box: zero. Sucker: you.',
    },
  },
  {
    when: ['won', 'i:natural'],
    lines: {
      'one-roll-one-sucker': 'Sucker on roll one. I was yawning.',
    },
  },
  {
    when: ['won', 'i:bought_it'],
    lines: {
      'got-you-free': 'I bought my Sucker. You I got free.',
    },
  },
  {
    when: ['won', 'i:four_score'],
    lines: {
      'collect-suckers': 'All those Suckers, and then you.',
    },
  },
  {
    when: ['won', 'they-scored-sucker'],
    lines: {
      'beat-a-sucker': 'You rolled a Sucker. I beat one.',
      'nice-sucker-shame': 'Nice Sucker. Shame about the rest.',
      'you-got-sucker-i-got-win': 'You got your Sucker. I got you.',
    },
  },
  {
    when: ['won', 'sucker-decided-it'],
    lines: {
      'one-sucker-beat-another': 'My Sucker beat a bigger one. You.',
      'my-sucker-says-hi': 'My Sucker says hi. It won this.',
    },
  },
  {
    when: ['won', 'bonus-decided-it'],
    lines: {
      'upper-bonus-do-the-math': 'Upper bonus. Do the math. I did.',
      'thirty-five-reasons': 'Thirty-five reasons you lost.',
    },
  },
  {
    when: ['won', 'they:so_close'],
    lines: {
      'missed-bonus-by-that': 'You missed the bonus by THAT much.',
    },
  },
  {
    when: ['won', 'they:scratch_fever'],
    lines: {
      'scratched-to-second': 'You scratched your way to second.',
      'got-an-itch': 'You scratch more than my cat.',
    },
  },
  {
    when: ['won', 'they-had-4-zeros'],
    lines: {
      'zeros-and-no-commas': 'All those zeros and no commas.',
      'counted-your-zeros': 'I counted your zeros. Took a while.',
    },
  },
  {
    when: ['won', 'i-had-no-zeros'],
    lines: {
      'spotless-scorecard': 'Zero zeros. One win. Zero mercy.',
    },
  },
  {
    when: ['won', 'they:double_digits'],
    lines: {
      'score-or-age': 'Is that a score or a shoe size?',
      'double-digits-adorable': 'Double digits. Adorable.',
      'hundred-right-there': 'Your score is missing a digit.',
    },
  },
  {
    when: ['won', 'i:club_400'],
    lines: {
      'broke-400-and-you': 'I broke 400. And you.',
      'score-zip-code': 'My score needs its own zip code.',
    },
  },
  {
    when: ['won', 'they-scored-300'],
    lines: {
      'great-score-wrong-opponent': 'Great score. Wrong opponent.',
    },
  },
  {
    when: ['won', 'i:giant_killer'],
    lines: {
      'supposed-to-be-good': "Aren't you supposed to be good?",
      'down-goes-favorite': 'Down goes the favorite.',
      'rating-is-confused': 'Your rating is mostly decorative.',
    },
  },
  {
    when: ['won', 'winner-owns-loser'],
    lines: {
      'five-its-a-hobby': 'Five straight. This is my hobby now.',
      'basically-my-warm-up': "You're basically my warm-up now.",
      'got-your-number': "I've got your number. It's zero.",
    },
  },
  {
    when: ['won', 'i:hot_streak'],
    lines: {
      'winning-is-repetitive': 'Winning is getting repetitive.',
      'five-straight-next': 'Five straight wins. Next!',
    },
  },
  {
    when: ['won', 'i:on_fire'],
    lines: {
      'ten-straight-my-fault': "Ten straight wins. I'm the problem.",
    },
  },
  {
    when: ['won', 'they:ice_cold'],
    lines: {
      'cold-streak-bundle-up': 'Cold streak? Bundle up.',
      'losing-streak-healthy': "Your losing streak's in great shape.",
    },
  },
  {
    when: ['won', 'i:nemesis'],
    lines: {
      'ten-games-keep-coming-back': 'Happy tenth game. I got you a loss.',
    },
  },
  {
    when: ['won', 'they:welcome_mat'],
    lines: {
      'my-first-game': 'I skipped the tutorial, by the way.',
      'did-i-do-it-right': "I'm new. Is it always this easy?",
      'beginners-luck-sure': "Beginner's luck? Sure. Call it that.",
    },
  },
  {
    when: ['won', 'i:welcome_wagon'],
    lines: {
      'welcome-to-sucker': "Welcome to Sucker. You're it.",
      'first-game-gets-worse': 'First game? It gets worse.',
      'thanks-for-stopping-by': 'That was the easy level, rookie.',
    },
  },
  {
    when: ['won', 'i:blitz'],
    lines: {
      'under-an-hour': 'Beat you fast. I had plans.',
      'quick-and-painful': "I've waited longer for a pizza.",
    },
  },
  {
    when: ['won', 'i:the_long_game'],
    lines: {
      'took-a-month-to-lose': 'You took a month to lose.',
      'month-worth-it': 'A month of my life. Worth it.',
    },
  },
  {
    when: ['won', 'they:sucker_born_every_minute'],
    lines: {
      'chased-became': 'You chased a Sucker and became one.',
      'extra-rolls-no-sucker': 'You bought all those rolls for that?',
    },
  },
  {
    when: ['won', 'they:all_in_all_gone'],
    lines: {
      'went-for-broke': 'You went for broke. Nailed it.',
    },
  },
  {
    when: ['won', 'they:shouldve_kept_it'],
    lines: {
      'mulligan-aged-poorly': 'Your Mulligan aged poorly.',
      'shouldve-kept-it': 'You paid good tokens to do worse.',
    },
  },
  {
    when: ['won', 'i:do_over'],
    lines: {
      'take-two-masterpiece': 'One Mulligan later, you lost.',
    },
  },
  {
    when: ['won', 'they:wrong_box'],
    lines: {
      'sucker-box-right-there': 'Your Sucker box was RIGHT there.',
    },
  },
  {
    when: ['won', 'they:buyers_remorse'],
    lines: {
      'gave-up-sucker-then-rolled': 'You dumped Sucker. It came back mad.',
      'timing-is-everything': 'Your Sucker showed up. Nobody home.',
    },
  },
  {
    when: ['won', 'i:straight_out_the_gate'],
    lines: {
      'first-roll-straight': 'Straight on roll one. Crooked grin.',
    },
  },
  {
    when: ['won', 'they-never-punched'],
    lines: {
      'never-threw-a-punch': 'Are your fists just for show?',
      'allowed-to-punch': "You're allowed to punch, you know.",
    },
  },
  {
    when: ['won', 'nobody-punched'],
    lines: {
      'so-civilized': 'Won without throwing a punch.',
      'beat-you-politely': 'I beat you politely this time.',
    },
  },
  {
    when: ['won', 'lead-changed-4-times'],
    lines: {
      'back-and-mostly-forth': 'We took turns leading. I went last.',
      'borrowed-the-lead': 'You only ever borrowed the lead.',
    },
  },
  {
    when: ['won', 'i-gained-rating'],
    lines: {
      'rating-points': 'Thanks for the rating points.',
      'rating-looks-good-on-me': 'Your rating points look good on me.',
    },
  },
  {
    when: ['won', 'speaking-first'],
    lines: {
      speechless: 'Speechless? I get that a lot.',
      'let-me-guess-dice': 'Let me guess. The dice did it.',
      'wait-for-excuse': "I'll wait while you find an excuse.",
      'any-last-words': 'Got a last word? Make it funny.',
    },
  },
  {
    when: ['won', 'replying'],
    lines: {
      'cute-anyway': 'Cute. Anyway, I won.',
      'cant-hear-you-up-here': "I can't hear you from up here.",
      'winner-is-talking': 'Shh. The winner is talking.',
      'you-picked-that': 'You lost AND picked that line?',
      'scorecard-said-it-better': 'Your scorecard said it better.',
      'losing-side-say-something': 'Did the losing side say something?',
    },
  },
  {
    when: ['won', 'they-said:luck'],
    lines: {
      'dice-have-taste': 'The dice have taste. They picked me.',
      'dice-dont-mind': 'Even your excuses rolled badly.',
      'luck-skill-either-way': 'Luck. Skill. You lost either way.',
      'its-you': "It's not the dice. It's you.",
    },
  },
  {
    when: ['won', 'they-said:rematch'],
    lines: {
      'want-more-of-this': 'Rematch? You want MORE of this?',
      'another-win-handy': 'Sure. I could use another win.',
      'bring-better-dice': 'Rematch? Bring better dice.',
    },
  },
  {
    when: ['won', 'they-said:excuse'],
    lines: {
      'ten-out-of-ten-excuse': 'Ten out of ten excuse. Still lost.',
      'excuse-museum': 'Put that excuse in a museum.',
      'id-use-that-excuse': "I'd use that excuse too. If I lost.",
      'excuse-needs-excuse': 'Your excuse needs an excuse.',
    },
  },
  {
    when: ['won', 'they-said:foul'],
    lines: {
      'appeal-denied': 'Appeal denied.',
      'checked-the-footage': 'We checked the replay. We laughed.',
      'judges-have-spoken': 'Case closed. You lost the case, too.',
    },
  },
  {
    when: ['won', 'they-said:threat'],
    lines: {
      'shaking-with-laughter': "I'm shaking. With laughter.",
      'aww-a-threat': 'Ooh, scary. Now do it in a cape.',
      'mark-my-calendar': "Cool. I'll schedule your next loss.",
      'big-words-second-place': 'Big words from second place.',
    },
  },

  // --------------------------------------------------------------- I lost
  {
    when: ['lost'],
    lines: {
      'nobody-impressed': "You won. Nobody's impressed.",
      'mulligan-whole-game': "I'm Mulliganing this whole game.",
      'congrats-hate-it': 'Congrats. I hate it.',
      'through-my-teeth': 'Good game. Said through my teeth.',
      'fine-you-win': 'Fine. You win. Ugh.',
      'dont-you-dare-enjoy': "Don't you dare enjoy this.",
      'never-liked-you': 'I liked you better before you won.',
      'no-longer-speaking': 'We are no longer speaking.',
      'nobody-saw-that': 'Nobody saw that, right?',
      'never-happened': 'This never happened.',
      'losing-builds-character': "Losing builds character. I'm huge.",
      'another-universe': 'In another universe, I won that.',
      'hands-are-fists': "I'd clap, but my hands are fists.",
      'take-win-get-out': 'Take your win and get out.',
      'victory-smells-funny': 'Your victory smells funny.',
      'villain-this-round': 'You win this round, villain.',
      rude: 'You won? Rude.',
      booo: 'You won. Boo. Booooo.',
      'still-the-favorite': "You won. I'm still more fun.",
      'frame-it-proof': "Frame it. I'm denying everything.",
      'all-but-the-score': 'I won everything except the game.',
      'dont-get-used-to-it': "You won. Don't get used to it.",
      'dice-under-the-couch': 'May your dice roll under the couch.',
      'not-crying-youre-gloating': "I'm not crying. You're gloating.",
      'lose-to-someone-else': 'I demand to lose to someone else.',
      'going-to-be-so-annoying': "Ugh. You're going to be so annoying.",
    },
  },
  {
    when: ['lost', 'retired'],
    lines: {
      'not-a-strategy': "Luck isn't a strategy.",
      'run-it-back-coward': 'Run it back, coward.',
      'wont-last': "Enjoy it. It won't last.",
    },
  },
  {
    when: ['lost'],
    about: 'luck',
    lines: {
      'got-lucky': 'You got lucky, Sucker.',
      'loaded-dice': 'Those dice are definitely loaded.',
      'you-won-not-a-strategy': "You won. Luck isn't a strategy.",
      'dice-manager': 'I want to speak to the dice manager.',
      'dice-in-time-out': 'My dice are in time-out.',
      'returning-dice': "I'm returning these dice.",
      'blame-dice-and-you': 'I blame the dice. And you.',
      'dice-in-counseling': 'The dice and I need some space.',
    },
  },
  {
    when: ['lost'],
    about: 'rematch',
    lines: {
      'rematch-now': 'Rematch. Now.',
      'you-won-run-it-back': 'You won. Run it back, coward.',
      'payback-rematch': 'Payback is a rematch away.',
      'fine-fine-rematch': "I'm fine. This is fine. REMATCH.",
      'hated-that-again': 'Hated that. Again?',
      'bring-snacks': "Rematch. I'll bring the grudge.",
      'telling-your-mother': "Rematch, or I'm telling my mom.",
    },
  },
  {
    when: ['lost'],
    about: 'excuse',
    lines: {
      'warming-up': 'I was just warming up.',
      'looked-sad': 'I let you win. You looked sad.',
      'cat-was-rolling': 'The cat was rolling for me.',
      'thumb-slipped': 'My thumb slipped. Thirteen times.',
      'holding-it-upside-down': 'I was holding my phone upside down.',
      'sun-in-my-eyes': 'The sun was in my eyes.',
      'dice-had-a-cold': 'My dice had a cold.',
      'eyes-closed': 'I was playing with my eyes closed.',
    },
  },
  {
    when: ['lost'],
    about: 'foul',
    lines: {
      asterisk: 'Put an asterisk on that win.',
      recount: 'I demand a recount.',
      'security-footage': 'I want to see the security footage.',
      'dice-lawyer': 'The dice will hear from my lawyer.',
      robbed: 'Dust those dice for fingerprints.',
      'one-of-us-cheated': 'Somebody cheated. I suspect a die.',
      'do-over-and-apology': 'I want a do-over. And an apology.',
      'greased-my-dice': 'Somebody greased my dice.',
    },
  },
  {
    when: ['lost'],
    about: 'threat',
    lines: {
      'saving-punches': 'Next game, I punch everything.',
      'next-game-mine': 'Next game is mine, Sucker.',
      plotting: "I'm not mad. I'm plotting.",
      'isnt-over': "This isn't over, Sucker.",
      'on-my-list': "You're off my holiday card list.",
      'sleep-well-sucker': "I'm starting a training montage.",
      'calendar-invite': 'My revenge has a calendar invite.',
      'gloat-fast': "Gloat fast. I'm coming back.",
      'remember-this-forever': 'I will remember this. Forever.',
      'enjoy-view-coming-up': 'Enjoy the win. I want it back.',
      'when-you-lose-party': "When you lose, I'm throwing a party.",
    },
  },
  {
    when: ['lost', 'by-5-or-less'],
    lines: {
      'rounding-error': 'You won by a rounding error.',
      'sneeze-decides': "One sneeze and I'd have won that.",
      'barely-beat-me': 'So you barely beat me. Congrats.',
      'rather-be-crushed': "That close? I'd rather be crushed.",
    },
  },
  {
    when: ['lost', 'by-one'],
    lines: {
      'one-point-kidding': 'ONE POINT. Are you kidding me?',
      'one-point-typo': "One point isn't a win. It's a typo.",
      'one-point-eat-dice': "Lost by one. I'm eating the dice.",
    },
  },
  {
    when: ['lost', 'by-30-or-more'],
    lines: {
      'that-ones-on-me': "Okay. Maybe I'll read the rules.",
      'was-that-legal': 'Was that legal? It felt illegal.',
    },
  },
  {
    when: ['lost', 'by-75-or-more'],
    lines: {
      'you-can-stop-winning': 'You can stop winning now.',
      'it-was-weather': "That wasn't a loss. It was weather.",
      'was-i-even-there': 'Was I even in that game?',
      'call-my-mom': 'I lost so badly I want my mom.',
      'mercy-rule': 'Ever heard of a mercy rule?',
      'tell-my-scorecard': 'Tell my scorecard I loved it.',
    },
  },
  {
    when: ['lost', 'they:walk_off'],
    lines: {
      'mid-victory-dance': 'I was mid victory dance.',
      'told-people-i-won': "I'd already told people I won.",
      'i-had-you': 'I had it won. I HAD it.',
      'one-more-turn': 'Give me one more turn. ONE.',
      'stole-that-last-turn': 'You beat me on the LAST turn?!',
    },
  },
  {
    when: ['lost', 'i:choke_artist'],
    lines: {
      'dont-talk-about-lead': "I don't want to talk about my lead.",
      'where-did-my-lead-go': 'Where did my lead go? WHERE?',
      'up-a-hundred': 'I was up a hundred. UP A HUNDRED.',
      'gave-you-a-comeback': 'Enjoy the comeback I gave you.',
    },
  },
  {
    when: ['lost', 'they:wire_to_wire'],
    lines: {
      'shared-the-lead': "You could've shared the lead.",
      'stared-at-your-back': 'I ate your dust all game.',
      'peaked-at-start': 'I peaked at the opening screen.',
    },
  },
  {
    when: ['lost', 'they:buzzer_beater'],
    lines: {
      'last-turn-was-a-crime': 'Your last turn was a crime.',
      'saved-it-evil': 'Saved it for your last turn? Evil.',
    },
  },
  {
    when: ['lost', 'i:glass_jaw'],
    lines: {
      'all-punches-no-talent': 'You win. All punches, no talent.',
      'win-without-punches': 'Win one without the punches.',
      'scorecard-black-eye': 'My scorecard has a black eye.',
    },
  },
  {
    when: ['lost', 'they:flurry'],
    lines: {
      'punch-everything': 'You punched every score I loved.',
      'boxing-not-dice': 'You won a boxing match, not dice.',
    },
  },
  {
    when: ['lost', 'they:iron_chin'],
    lines: {
      'punched-you-still-won': 'I punched you and you STILL won?',
      'made-of-concrete': 'What are you made of? Concrete?',
      'fists-hurt': 'My fists hurt more than you do.',
    },
  },
  {
    when: ['lost', 'i:whiff_city'],
    lines: {
      'punches-need-glasses': 'My punches need glasses.',
      'punched-everything-but-you': 'I missed you. Not in the sweet way.',
      'stand-still': 'Next time, hold your score still.',
      'beat-up-the-air': 'I beat up the air. You beat me.',
    },
  },
  {
    when: ['lost', 'i:cant_miss_missed'],
    lines: {
      '75-is-a-lie': '75% is a lie. I have proof.',
      '75-seventy-five': 'I MISSED at 75%. SEVENTY-FIVE!',
    },
  },
  {
    when: ['lost', 'they:one_inch_punch'],
    lines: {
      '10-still-mad': 'You landed a 10% punch. Still mad.',
    },
  },
  {
    when: ['lost', 'i:sucker_punched'],
    lines: {
      'punched-my-sucker': 'You punched my SUCKER.',
      'give-back-my-sucker': 'Give me back my Sucker.',
      'deleted-my-sucker': 'You deleted my Sucker. Monster.',
    },
  },
  {
    when: ['lost', 'i:boomerang'],
    lines: {
      'swung-missed-decked': 'I swung, missed, and got decked.',
      'worst-punch': 'My punch came back with friends.',
    },
  },
  {
    when: ['lost', 'i:backfire'],
    lines: {
      'punched-you-upward': 'I punched you UPWARD.',
      'my-own-punch-helped': 'My fist works for you now, huh?',
    },
  },
  {
    when: ['lost', 'i:bought_a_goose_egg'],
    lines: {
      'tokens-for-a-zero': 'I paid tokens for a ZERO.',
      'refund-on-that-zero': "I'd like a refund on that zero.",
    },
  },
  {
    when: ['lost', 'i:money_pit'],
    lines: {
      'never-hold-tokens': 'Never let me hold tokens again.',
      'loss-at-full-price': 'I bought that loss at full price.',
    },
  },
  {
    when: ['lost', 'i-had-tokens-left'],
    lines: {
      'spending-every-token': "Next time, I'm spending every token.",
      'forgot-i-had-tokens': 'I forgot I still had tokens.',
      'at-least-im-rich': "At least I'm rich.",
    },
  },
  {
    when: ['lost', 'i-was-broke'],
    lines: {
      'broke-and-bitter': 'Broke and bitter. Thanks.',
      'gave-every-token': 'Every token gone. For THIS?',
      'not-a-token-or-a-win': 'No tokens. No win. No comment.',
    },
  },
  {
    when: ['lost', 'they:penny_pincher'],
    lines: {
      cheapskate: 'You won for free. Cheapskate.',
      'spend-one-token': 'You beat me and spent NOTHING?',
    },
  },
  {
    when: ['lost', 'they:high_roller'],
    lines: {
      'bought-that-win': 'You bought that win.',
      'needed-all-those-tokens': 'You needed ALL those tokens to win?',
    },
  },
  {
    when: ['lost', 'they-zeroed-sucker'],
    lines: {
      'won-with-zero-sucker': 'You won with a ZERO in Sucker?!',
    },
  },
  {
    when: ['lost', 'i-zeroed-sucker'],
    lines: {
      'zero-for-sucker': 'I zeroed Sucker. And my dignity.',
      'one-box-with-my-name': 'I zeroed the box named after me.',
    },
  },
  {
    when: ['lost', 'they:natural'],
    lines: {
      'sucker-on-roll-one': 'You rolled a Sucker on roll ONE?!',
      'nobody-rolls-first-try': 'Nobody rolls a Sucker first try.',
    },
  },
  {
    when: ['lost', 'they:bought_it'],
    lines: {
      'you-bought-that-sucker': 'You BOUGHT that Sucker.',
      'store-bought-suckers': "Store-bought Suckers don't count.",
    },
  },
  {
    when: ['lost', 'they:four_score'],
    lines: {
      'leave-some-suckers': 'Leave some Suckers for me.',
      'who-rolls-that-many': 'Who rolls THAT many Suckers?',
    },
  },
  {
    when: ['lost', 'i-scored-sucker'],
    lines: {
      'rolled-a-sucker-and-lost': 'I rolled a Sucker and LOST?',
      'at-least-i-got-sucker': 'My Sucker deserved a better ending.',
    },
  },
  {
    when: ['lost', 'sucker-decided-it'],
    lines: {
      'minus-that-sucker': 'Minus that Sucker, I win.',
      'sucker-won-not-you': 'That Sucker won it. Not you.',
    },
  },
  {
    when: ['lost', 'bonus-decided-it'],
    lines: {
      'upper-section-nerd': 'You won in the upper section. Nerd.',
      'won-by-a-bonus': 'You won by a bonus. A BONUS.',
    },
  },
  {
    when: ['lost', 'i:so_close'],
    lines: {
      'can-still-see-bonus': 'I could SMELL that upper bonus.',
    },
  },
  {
    when: ['lost', 'i:scratch_fever'],
    lines: {
      'scratching-was-strategy': 'Scratching was a strategy. Was.',
    },
  },
  {
    when: ['lost', 'i-had-4-zeros'],
    lines: {
      'swiss-cheese': 'My scorecard is Swiss cheese.',
      'collect-zeros': 'I collect zeros now.',
    },
  },
  {
    when: ['lost', 'i-had-no-zeros'],
    lines: {
      'no-zeros-still-lost': 'Not one zero, and I still lost.',
    },
  },
  {
    when: ['lost', 'i:double_digits'],
    lines: {
      'aiming-for-double-digits': 'I was aiming for double digits.',
      'score-stays-between-us': 'My score stays between us.',
      'neither-showed-up': "Don't look at my score. It's shy.",
    },
  },
  {
    when: ['lost', 'they:club_400'],
    lines: {
      'who-scores-400': 'Who scores 400?! Who ARE you?',
      'score-was-disgusting': 'Your score was disgusting. Respect.',
    },
  },
  {
    when: ['lost', 'i-scored-300'],
    lines: {
      'scored-300-and-lost': 'I broke 300 and LOST?',
      'wins-any-other-day': 'My score wins any other day.',
      'played-great-hate-this': 'I played great. I hate this.',
    },
  },
  {
    when: ['lost', 'i:banana_peel'],
    lines: {
      'lost-to-you': 'I lost to YOU? Check the ratings.',
      'rating-needs-a-minute': 'My rating is going to need a minute.',
      'broken-clock': 'Even a broken clock wins sometimes.',
    },
  },
  {
    when: ['lost', 'winner-owns-loser'],
    lines: {
      'get-another-hobby': 'Five straight wins? Get a new hobby.',
      'now-its-personal': "Okay, now it's personal.",
      'statistically-mine': "The next one's mine. Statistically.",
    },
  },
  {
    when: ['lost', 'they:hot_streak'],
    lines: {
      'streak-makes-me-sick': 'Your winning streak makes me sick.',
      'somebody-stop-you': 'Someone should stop you. I tried.',
    },
  },
  {
    when: ['lost', 'i:ice_cold'],
    lines: {
      'five-losses-due': 'Five straight losses. Personal best.',
      'on-a-streak-dont-ask': "I'm on a streak. The wrong kind.",
    },
  },
  {
    when: ['lost', 'i:deep_freeze'],
    lines: {
      'ten-losses-an-art': "I've lost ten straight. It's an art.",
    },
  },
  {
    when: ['lost', 'i:nemesis'],
    lines: {
      'ten-games-not-done': 'Ten games. When do you get worse?',
    },
  },
  {
    when: ['lost', 'i:welcome_mat'],
    lines: {
      'youre-new': "You're NEW?",
      'beginners-luck': "Beginner's luck. Write that down.",
    },
  },
  {
    when: ['lost', 'they:welcome_wagon'],
    lines: {
      'my-first-game-shame': 'It was my FIRST game, you monster.',
      'beat-a-rookie': 'You beat a rookie. Proud?',
    },
  },
  {
    when: ['lost', 'i:blitz'],
    lines: {
      'fast-and-rude': 'That was fast. I blinked and lost.',
      'under-an-hour-efficient': 'I lost in under an hour. Efficient.',
    },
  },
  {
    when: ['lost', 'i:the_long_game'],
    lines: {
      'gave-this-a-month': 'A month of hope. Gone. Thanks.',
    },
  },
  {
    when: ['lost', 'i:sucker_born_every_minute'],
    lines: {
      'one-die-away': 'I was ONE die away. Over and over.',
      'followed-off-a-cliff': 'I followed a Sucker into a ditch.',
    },
  },
  {
    when: ['lost', 'i:all_in_all_gone'],
    lines: {
      'everything-on-one-die': 'My LAST token died chasing one die.',
    },
  },
  {
    when: ['lost', 'i:shouldve_kept_it'],
    lines: {
      'mulligan-my-mulligan': 'I want to Mulligan my Mulligan.',
      'mulliganed-a-better-turn': 'I Mulliganed a BETTER turn.',
    },
  },
  {
    when: ['lost', 'they:do_over'],
    lines: {
      'mulligan-should-be-illegal': 'That Mulligan should be illegal.',
    },
  },
  {
    when: ['lost', 'i:wrong_box'],
    lines: {
      'had-one-job': 'Wrong box. I had ONE job.',
    },
  },
  {
    when: ['lost', 'i:buyers_remorse'],
    lines: {
      'dealt-away-then-rolled': 'I dealt away Sucker. Fate laughed.',
    },
  },
  {
    when: ['lost', 'they:straight_out_the_gate'],
    lines: {
      'first-roll-straight-suspicious': 'First-roll straight? Suspicious.',
    },
  },
  {
    when: ['lost', 'i-never-punched'],
    lines: {
      'shouldve-punched-you': "I should've punched your best turn.",
      'last-time-nice': "That's the last time I play nice.",
    },
  },
  {
    when: ['lost', 'lead-changed-4-times'],
    lines: {
      whiplash: 'The lead and I kept breaking up.',
    },
  },
  {
    when: ['lost', 'i-lost-rating'],
    lines: {
      'rating-thief': 'Enjoy my rating points. Thief.',
      'rating-points-back': 'My rating points will miss me.',
    },
  },
  {
    when: ['lost', 'speaking-first'],
    lines: {
      'go-ahead-gloat': 'Go ahead. Gloat. Get it over with.',
      'not-one-word': 'I lost. Not one word out of you.',
      'whatever-you-say-dont': "Whatever you're about to say, don't.",
    },
  },
  {
    when: ['lost', 'replying'],
    lines: {
      'won-before': "Act like you've won before.",
      'sore-winner': 'Sore winner.',
      'talk-is-cheap': 'Talk is cheap. Like your win.',
      'cooler-in-your-head': 'You won AND you talk? Pick one.',
      'put-it-on-a-mug': 'Wow. Put it on a mug, champ.',
      'practiced-that-line': 'You rehearsed that gloat, huh?',
      'ignoring-you': "Quiet. I'm sulking.",
    },
  },

  // --------------------------------------------------------------- We tied
  {
    when: ['tied', 'retired'],
    lines: {
      'two-suckers': 'Two Suckers. Same score.',
      'no-mercy': 'Next time, no mercy.',
      'two-out-of-three': 'Best two out of three?',
      'run-it-back': 'Run it back.',
      'never-speak': "Let's never speak of this.",
      'didnt-lose': "Technically, I didn't lose.",
      balanced: 'Perfectly balanced. Annoyingly so.',
    },
  },
  {
    when: ['tied'],
    lines: {
      'everybody-sucker': "Nobody wins. Everybody's a Sucker.",
      'dead-even': 'Dead even. For now.',
      'count-it-win': "A tie? I'll take it as a win.",
      'didnt-win': "Technically, you didn't win.",
      'better-personality': 'Same score. Better personality.',
      'tied-with-you': 'Tied with you? Embarrassing.',
      'dice-undecided': "The dice can't decide either.",
      'great-minds-roll': 'Even my victory dance is confused.',
      'stop-copying': 'Stop copying my score.',
      'both-average': "So we're both average.",
      'thirteen-turns-for-this': 'Thirteen turns. For a TIE?',
      'nobody-gets-to-brag': 'Nobody gets to brag. I hate it.',
      'evening-back': 'A tie? I want my time back.',
      'universe-said-meh': "The universe said 'meh.'",
      'couldnt-even-lose-right': "Tied? You can't even lose right.",
      'half-the-trophy': 'I want my half of the trophy.',
      'both-lost': 'We both lost. Admit it.',
      'only-one-rematch': 'Rematch. There can be only one.',
      'somebody-blink': 'Somebody was supposed to blink.',
      'dice-hate-us-both': 'A tie. The dice hate us both.',
      'tied-youre-welcome': "We tied. You're welcome.",
      'tying-the-best': 'Congrats on tying the best.',
    },
  },
  {
    when: ['tied', 'nobody-punched'],
    lines: {
      'one-punch-settles': "A Sucker Punch would've settled it.",
    },
  },
  {
    when: ['tied', 'they-had-tokens-left'],
    lines: {
      'one-more-extra-roll': 'You were saving up for a tie?',
    },
  },
  {
    when: ['tied', 'i-had-tokens-left'],
    lines: {
      'had-tokens-left': 'I kept my tokens. And my regrets.',
    },
  },
  {
    when: ['tied', 'lead-changed-4-times'],
    lines: {
      'back-and-forth-for-a-tie': 'We took turns losing the lead.',
    },
  },
  {
    when: ['tied', 'speaking-first'],
    lines: {
      'dont-gloat-about-a-tie': "Don't you dare brag about a tie.",
    },
  },
  {
    when: ['tied', 'replying'],
    lines: {
      'tied-and-still-talking': "We tied and you're still talking?",
      'save-it-for-tiebreaker': 'Save it for the tiebreaker.',
    },
  },
] as const satisfies readonly LineGroup[];

type KeysOf<Lines> = Lines extends unknown ? keyof Lines : never;

export type PartingShotLineId = KeysOf<(typeof groups)[number]['lines']>;
export type PartingShotLine = {
  id: PartingShotLineId;
  text: string;
  about?: PartingShotTheme;
  when: readonly PartingShotFact[];
};

export const partingShotLines: readonly PartingShotLine[] = (groups as readonly LineGroup[]).flatMap(
  ({ about, lines, when }) =>
    Object.entries(lines).map(([id, text]) => ({ about, id: id as PartingShotLineId, text, when })),
);

const linesById = new Map<string, PartingShotLine>(partingShotLines.map((line) => [line.id, line]));

export function isPartingShotLineId(value: unknown): value is PartingShotLineId {
  return typeof value === 'string' && linesById.has(value);
}

// Stored ids may come from a newer release; fall back instead of failing.
export function getPartingShotText(lineId: string) {
  return linesById.get(lineId)?.text ?? 'Sucker!';
}

export function getPartingShotTheme(lineId: string) {
  return linesById.get(lineId)?.about;
}
