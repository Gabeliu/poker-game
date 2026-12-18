import type { ReactNode } from "react";
import { CHARACTERS, type CharacterId } from "@/lib/characters";
import { DARES, THROW_LABELS, type DareId, type RepTier, type ThrowItem } from "@/lib/club";

/** One Regular's words: everything but their name. */
export interface CharacterText {
  species: string;
  role: string;
  instrument: string;
  blurb: string;
  skill: { name: string; line: string };
  ultimate: { name: string; line: string };
  win: { name: string; line: string };
}

const RANK_NAME: Record<number, string> = {
  2: "Deuce", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine", 10: "Ten",
  11: "Jack", 12: "Queen", 13: "King", 14: "Ace",
};
const plural = (rank: number): string => (rank === 6 ? "Sixes" : `${RANK_NAME[rank]}s`);
const face = (rank: number): string => ({ 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A" } as Record<number, string>)[rank] ?? String(rank);

/**
 * Every word a player reads, in English. This is the shape the other
 * languages fill in (zh.tsx is typed as `Dict`, so a missing line is a
 * type error). Entries that wrap a value are functions; entries with
 * markup in them return React nodes.
 *
 * Names are never translated: players' names, the Regulars' names and
 * "Felt Poker" stay as they are.
 */
export const en = {
  meta: {
    title: "Felt — Play poker with friends",
    description: "Create a private poker table, share the link, and play Texas Hold'em with virtual chips in real time.",
    turnTitle: "▶ Your turn! · Felt Poker",
    ownerTitle: "Who's played · Felt",
  },

  language: {
    /** The switch's own label: always shows both, so either reader finds it. */
    label: "Language · 语言",
    en: "EN",
    zh: "中文",
    change: "Change language",
  },

  common: {
    you: "You",
    player: "Player",
    someone: "Someone",
    host: "Host",
    chips: "chips",
    cancel: "Cancel",
    close: "Close",
    /** Between names in a list. */
    listSep: ", ",
    /** For screen readers: the corner where messages pop up, and their × button. */
    notifications: "Notifications",
    closeNotification: "Close notification",
    back: "Back",
    remove: "Remove",
    approve: "Approve",
    reject: "Reject",
    nextHand: "Next hand",
    loading: "Loading…",
    roomCode: "Room code",
    displayName: "Your display name",
    namePlaceholder: "e.g. Gabriel",
    joinTable: "Join table",
    defaultRoomName: "Poker Night",
  },

  home: {
    menu: "Game menu",
    howToPlay: "How to play",
    guideIntro: "Private, no-limit Texas Hold’em for 2–8 friends. Play chips only. No account needed.",
    guideSteps: [
      ["Get everyone in.", "Create a table, set the blinds and send the invite link. Got a code? Pick Join Table and paste it in."],
      ["Grab a seat.", "Request your chips. The host sets buy-in limits, approves or declines requests and can check the ledger."],
      ["Deal the first hand.", "Once two players are seated with chips, the host can start. You get two private cards. Five shared cards come out in three rounds."],
      ["Take the pot.", "Check or bet when play reaches you. Facing a bet, call, raise or fold. The best five-card hand wins, or the last player left if everyone else folds."],
    ] as [string, string][],
    guideOutro: "Watch the turn timer, talk in chat and replay the action in hand history. You can adjust sound at any time.",
    playPoker: "Play poker",
    welcomeBack: (name: ReactNode): ReactNode => <>Welcome back, <b>{name}</b>.</>,
    tagline: (): ReactNode => <>Texas Hold’em with <em>friends.</em></>,
    createTable: "Create table",
    createTitle: "Create a table",
    createIntro: "Set the blinds, then invite your friends.",
    roomName: "Room name",
    houseRulesLater: "Set buy-in limits and other house rules at the table.",
    creating: "Creating…",
    joinTitle: "Join a table",
    joinIntro: "Paste an invite link or enter the code from your host.",
    codePlaceholder: "Enter room code",
    footerPlayers: "2–8 players",
    footerChips: "Play chips only",
    opening: "Opening your table…",
    joining: "Joining table…",
    createFailed: "Couldn't create the room.",
  },

  /** Ace, hosting the title screen, and his Find the Ace trick. */
  ace: {
    signClick: "CLICK ME!",
    signTap: "TAP ME!",
    poke: "Poke Ace",
    play: "Play Find the Ace",
    game: "Find the Ace",
    streak: "Streak",
    best: "Best",
    faster: "Faster!",
    again: "Again",
    done: "Done",
    round: (n: number, line: string) => `Round ${n}. ${line}`,
    slots: ["Left", "Middle", "Right"] as [string, string, string],
    faces: { as: "ace of spades", kh: "king of hearts", qh: "queen of hearts" },
    slotCard: (slot: string, face: string | null) => `${slot} card${face ? `: ${face}` : ""}`,
    flipChip: (far: boolean): string => (far ? "Flip the far chip" : "Flip the near chip"),
    lines: {
      poke: [
        "Pick a card. Any card.",
        "Careful. The feathers are rented.",
        "I never bluff. I perform.",
        "Chips here are free. Pride isn't.",
        "Looking for a seat? Create a table.",
        "The ace? Oh, it's always somewhere.",
        "Tap my card if you're feeling lucky.",
      ],
      warn: "One more poke and it's showtime.",
      storm: "Fine. Showtime!",
      invite: "Psst. Fancy a trick? Tap my card.",
      watch: "Keep your eye on the ace.",
      pick: "Well? Where's my ace?",
      win: [
        "Sharp eyes. Again?",
        "Lucky. Or good? Let's find out.",
        "Bravo. I'll go faster.",
        "You're wasted on the cheap seats.",
      ],
      best: "A new best! Don't let it go to your head.",
      lose: [
        "Is this your card? No? Of course not.",
        "So close. Well, not really.",
        "Watch the hands, not the beak.",
        "The ace sends its regards.",
      ],
    },
  },

  /** The two special names (lib/vip.ts): how the game addresses them, their
   * passcode box, and the banner as they walk in. */
  vip: {
    gmoney: {
      name: "G-Money",
      passLabel: "G-Money passcode",
      passPlaceholder: "Only G-Money knows it",
      hail: "All hail G-Money!",
    },
    cindy: {
      name: "Cindy",
      passLabel: "Cindy's passcode",
      passPlaceholder: "Only Cindy knows it",
      hail: "Cindy descends",
      under: "A fairy walks among us",
    },
  },

  invite: {
    linkCopied: "Invite link copied",
    linkFailed: "Couldn't copy link — copy it from the address bar instead.",
    codeCopied: (code: string) => `Room code ${code} copied`,
    codeShown: (code: string) => `Room code: ${code}`,
  },

  shell: {
    expand: "Expand",
    collapse: "Collapse",
    expandLeft: "Expand players and history",
    collapseLeft: "Collapse players and history",
    expandChat: "Expand chat",
    collapseChat: "Collapse chat",
    openLeft: "Open players and history",
    openChat: "Open chat",
    leftPanel: "Players and history",
    chatPanel: "Chat",
    closeSidebar: "Close sidebar",
  },

  /** The blind errors come from shared code: see messages.ts. */
  blinds: {
    small: "Small blind",
    big: "Big blind",
  },

  bet: {
    step: (up: boolean, action: string, step: string) => `${up ? "Increase" : "Decrease"} ${action.toLowerCase()} by ${step}`,
    toCall: "Bet to call",
    minRaise: "Min raise to",
    minBet: "Min bet",
    amount: (action: string) => `${action} amount`,
    slider: "Bet amount slider",
    behind: (amount: ReactNode): ReactNode => <>You&apos;ll have {amount} behind</>,
    raiseTo: "Raise to",
    /** Quick-size buttons in the raise panel. */
    presetMin: "Min",
    presetPot: "Pot",
  },

  buyIn: {
    invalid: "Enter a valid chip amount.",
    sentNextHand: (amount: string) => `Request sent. If the host approves, your ${amount} chips are added at the start of the next hand.`,
    requestedTitle: "Buy-in requested",
    waiting: "Waiting for the host to approve your request…",
    waitingNextHand: " A hand is in progress, so the chips are added at the start of the next hand.",
    topUpTitle: "Request more chips",
    title: "Buy in",
    midHand: "A hand is in progress, so you can't use new chips in it — once the host approves, they're added to your stack at the start of the next hand.",
    topUpIntro: "Ask the host to add more chips to your stack.",
    intro: "How many chips would you like to buy in for? The host must approve before you can play.",
    amount: "Amount",
    min: (amount: string) => `Min ${amount}`,
    max: (amount: string) => `Max ${amount}`,
    submit: "Request Buy-In",
    /** The host's card for one request. */
    request: "Buy-in request",
    topUpRequest: "Additional chip request",
  },

  /** The betting keys, and the words for each action wherever it shows. */
  actions: {
    fold: "Fold",
    check: "Check",
    call: "Call",
    bet: "Bet",
    raise: "Raise",
    allIn: "All in",
    callAmount: (amount: string) => `Call ${amount}`,
    callAllIn: (amount: string) => `Call All-In ${amount}`,
    allInAmount: (amount: string) => `All In ${amount}`,
    checkFold: "Check/Fold",
    callAny: "Call Any",
    actInAdvance: "Act in advance",
    /** The bubble over a seat when someone acts. */
    cue: { Fold: "Fold", "All in": "All in", Raise: "Raise", Bet: "Bet", Call: "Call", Check: "Check", Offline: "Offline" },
    /** Added after a shouted cue ("Raise!"). */
    shout: "!",
  },

  dock: {
    outOfChips: "You're out of chips",
    requestedWaiting: (amount: string) => `${amount} requested — your host needs to approve it.`,
    buyMoreToPlay: "Buy more to keep playing.",
    requested: "Requested",
    buyMoreChips: "Buy More Chips",
    approvedNextHand: (amount: string): ReactNode => <><strong>+{amount} chips approved.</strong> They&apos;re added to your stack at the start of the next hand.</>,
    requestedNextHand: (amount: string): ReactNode => <><strong>{amount} chips requested.</strong> If your host approves, they&apos;re added at the start of the next hand.</>,
    buyInApprovedNextHand: (amount: string) => `Buy-in approved — ${amount} chips available next hand.`,
    stillNeedsApproval: "Your host still needs to approve it.",
    buyInToJoin: "Buy in to join the action.",
    buyInRequested: "Buy-In Requested",
    buyIn: "Buy In",
    runningTwice: (run: number) => `Running it twice — Run ${run}…`,
    runningOut: "Running it out…",
    acting: "Acting…",
    startHand: "Start Hand",
    startNextHand: "Start Next Hand",
    waitingForHost: "Waiting for the host to start the next hand…",
    sittingOut: "You're sitting out.",
    sitBackIn: "Sit back in",
    stack: "Stack",
    nextHandChips: (amount: string) => `+${amount} next hand`,
    chipRequestSent: "Chip request sent",
    buyMoreChipsLabel: "Buy more chips",
    sentNextHand: "Sent · next hand",
    requestSent: "Request sent",
    buyChips: "Buy Chips",
    nextHandIn: (seconds: number) => `Next hand in ${seconds}…`,
    dealing: "Dealing…",
    waitingFor: (name: string) => `Waiting for ${name}…`,
    handInProgress: "Hand in progress…",
    sitOutNextHand: "Sit out next hand",
    run: (n: number) => `Run ${n}`,
    /** The same, where there's only room for a tag. */
    runTag: (n: number) => `R${n}`,
    wins: (name: string, amount: string) => `${name} wins ${amount}`,
    revealedCards: "Revealed cards",
    scoop: "Scoop",
    runLine: (n: number, hand: string, won: boolean) => `Run ${n}: ${hand}${won ? " (won)" : ""}`,
  },

  table: {
    privateTable: "Your private table",
    game: "No Limit Hold’em",
    seated: (n: number) => `${n} / 8 players seated`,
    startHand: "Start Hand",
    copyInvite: "Copy Invite Link",
    readyHost: "The table is ready. Deal them in.",
    waitingToDeal: "Waiting for the host to deal",
    shown: "Shown",
    you: "(you)",
    pickSeat: (name: string) => `${name}, pick an open seat to join the table`,
    aPlayer: "a player",
    totalPot: "Total pot",
    uncalled: (amount: string, name: string) => `Uncalled ${amount} returned to ${name}`,
    mainPot: "Main",
    sidePot: (n: number) => `Side ${n}`,
    sitHere: "Sit Here",
    invitePlayer: "Invite Player",
    openSeat: "Open seat",
    takeSeat: "Take this seat",
    inviteToSeat: "Invite a player to this seat",
    openSeatMenu: "Open seat: move here or invite a player",
    moveHere: "Move here",
    moveAfterHand: "You can change seats once this hand is over.",
    allIn: "All-in",
    noChips: "No chips",
    sittingOut: "Sitting out",
    yourTurn: "Your Turn!",
    toWin: (share: string) => `${share} to win`,
    community: "Community cards",
    communityRun: (label: string) => `${label} community cards`,
    rabbitBoard: "Rabbit hunt: the cards that would have come.",
    faceDown: "Face-down card",
    cardName: (rank: string, suit: string) => `${rank} of ${suit}`,
    suits: { spades: "spades", hearts: "hearts", diamonds: "diamonds", clubs: "clubs" },
    hostGone: (name: string) => `Room disconnected — ${name} (host) has lost connection. The game is paused until they reconnect.`,
  },

  room: {
    game: " · No Limit Hold’em",
    codeAria: (spelled: string) => `Room code ${spelled}. Tap to copy.`,
    copyCode: "Copy room code",
    code: "Code",
    invite: "Invite Friends",
    settings: "Table settings",
    leave: "Leave table",
  },

  removeDialog: {
    title: (name: string) => `Remove ${name}?`,
    body: "They’ll be removed from the table right away. They can rejoin with a new invite link.",
  },

  players: {
    title: "Players",
    offline: "Offline",
    allIn: "All-in",
    folded: "Folded",
    sittingOut: "Sitting out",
    awaitingBuyIn: "Awaiting buy-in",
    outOfChips: "Out of chips",
    inHand: "In the hand",
    waitingNext: "Waiting for next hand",
    ready: "Ready",
  },

  history: {
    title: "Hand History",
    empty: "No hands played yet.",
    justNow: "just now",
    secondsAgo: (n: number) => `${n}s ago`,
    minutesAgo: (n: number) => `${n}m ago`,
    hoursAgo: (n: number) => `${n}h ago`,
    foldedOn: { preflop: "Folded preflop", flop: "Folded on the flop", turn: "Folded on the turn", river: "Folded on the river" } as Record<string, string>,
    folded: "Folded",
    tookIt: "Took it down",
    satOut: "Sat out",
    board: "Board",
    boardRun: (n: number) => `Board, run ${n}`,
  },

  chat: {
    title: "Chat",
    empty: "No messages yet.",
    input: "Chat message",
    placeholder: "Message…",
    send: "Send message",
  },

  ledger: {
    title: "Your chip history",
    empty: "No transactions yet.",
    current: "Current stack",
    types: {
      "initial-buy-in": "Initial buy-in",
      "additional-buy-in": "Additional buy-in",
      "hand-win": "Won hand",
      "hand-loss": "Lost hand",
      "host-adjustment": "Host adjustment",
    },
  },

  host: {
    requests: "Buy-in requests",
    noRequests: "No pending requests.",
    settingsTitle: "Room settings",
    tabTable: "Table",
    tabPlayers: "Players",
    roomName: "Room name",
    minBuyIn: "Min buy-in",
    noMin: "No minimum",
    maxBuyIn: "Max buy-in",
    noMax: "No maximum",
    turnTime: "Turn time limit (seconds)",
    turnRange: (min: number, max: number) => `Enter ${min} to ${max} seconds.`,
    aboveZero: "Must be greater than zero.",
    atLeastMin: "Must be at least the minimum.",
    allowTopUps: "Allow additional buy-ins",
    allowMidHand: "Allow joining mid-hand",
    allowRunTwice: "Allow run it twice",
    autoDeal: "Deal next hand automatically",
    autoDealHint: "A few seconds after each hand, like an online room",
    save: "Save settings",
    hostTag: "(host)",
    makeHost: "Make host",
  },

  runIt: {
    wantsTwiceWaiting: (asker: ReactNode, other: string): ReactNode => <>{asker} wants to run it twice &mdash; waiting on {other}&hellip;</>,
    deciding: (a: string, b: string) => `${a} and ${b} are deciding whether to run it twice…`,
    youChose: (choice: ReactNode, other: string): ReactNode => <>You chose to run it {choice} — waiting on {other}&hellip;</>,
    choice: { once: "once", twice: "twice" },
    onceUnlessAgree: "It runs once unless they agree.",
    wantsTwice: (name: string) => `${name} wants to run it twice`,
    question: "Run it once, or run it twice?",
    once: "Run it once",
    twice: "Run it twice",
    default: "Default",
    twiceAsAsked: (name: string) => `Run it twice, as ${name} asked`,
    hintAsked: "Agree and it runs twice; anything else runs it once.",
    hint: "Runs once unless you both pick twice.",
  },

  /** Someone asking for a seat back from another device. */
  seatClaim: {
    /** What the host can send back. Sent in English and shown to the asker in
     * their own language (see messages.ts). */
    reasons: [
      "I couldn't confirm it's really you — message me first.",
      "That player is still at the table.",
      "Please join under a different name.",
    ] as [string, string, string],
    cardLabel: (name: string) => `Seat request for ${name}`,
    eyebrow: "Seat request",
    says: (name: string, own: boolean): ReactNode => <>Someone on another browser or device says they&rsquo;re <strong>{name}</strong> and wants {own ? "your" : "that"} seat back.</>,
    ownNote: "If that's you switching devices, approve — this screen will be signed out of the seat.",
    holderOnline: (name: string) => `${name} is still connected on their current device. Approving signs that device out.`,
    holderOffline: (name: string) => `${name} is offline right now.`,
    caution: "They get the seat's chips and cards, so only approve if you're sure it's them.",
    tellWhy: "Tell them why — they’ll see this:",
    reasonGroup: "Reason for rejecting",
    other: "Something else…",
    yourReason: "Your reason",
    typeReason: "Type a short reason",
    send: "Send rejection",
  },

  /** Arriving at a table from an invite link. */
  entry: {
    leaving: "Leaving table…",
    reconnecting: "Reconnecting…",
    finding: "Finding your table…",
    takingSeat: "Taking your seat…",
    tableGone: "This table isn't open any more — check the code, or ask the host for a new link.",
    rejected: (name: string) => `The host didn’t give you ${name}’s seat.`,
    isThatYou: "Is that you?",
    joinedAs: (name: string) => `If you joined as ${name} from another browser or device, the host can give you that seat back, chips and all.`,
    askSeat: "Ask the host for my seat back",
    notYou: "Not you? Just pick a different name.",
    asked: (name: string) => `Asked the host for ${name}’s seat`,
    waitingAnswer: "Waiting for them to answer. Keep this page open — you’ll be seated the moment they approve.",
    cancelRequest: "Cancel request",
    join: "Join Table",
    connecting: "Connecting…",
    backHome: "Back to home",
  },

  sound: {
    title: "Sound and animation",
    muted: "Sound muted",
    settings: "Sound and animation settings",
    sound: "Sound",
    master: "Master volume",
    music: "Music",
    musicVolume: "Music volume",
    effects: "Sound effects",
    characterMoves: "Character moves",
    notifications: "Notifications",
    nowPlaying: (title: string, artist: string) => `Now playing: “${title}” by ${artist} – released under CC-BY 4.0`,
    animations: "Character animations",
    /** The line under the animation choice; `hint` is null when the device asks for reduced motion. */
    modeNote: (hint: string | null) =>
      `${hint ? `${hint}.` : "Your device asks for reduced motion, so character animations are off."} Looks only: never affects play.`,
    modes: {
      full: { label: "Full", hint: "Skills on raises, ultimates on all-ins" },
      lite: { label: "Lite", hint: "Short, compact versions" },
      ultimates: { label: "Ultimates only", hint: "Only all-ins perform" },
      off: { label: "Off", hint: "No character performances" },
    },
    fourColour: "Four-colour deck",
    fourColourHint: "Green clubs, blue diamonds",
    showHand: "Show my hand",
    showHandHint: "Names your best hand by your stack",
    throws: "Things thrown at players",
    throwsHint: "Tomatoes, roses and the rest, on their pictures",
    silent: "Play in silent mode",
    silentHint: "Keeps sound on when your phone’s ringer is switched off",
    credits: "Music & sound credits",
    creditMusic: (title: string, artist: string) => `“${title}” by ${artist} – released under CC-BY 4.0. www.scottbuckley.com.au`,
    creditStingers: "Character stingers: original phrases played on CC0 recordings — Swagbass (Karoryfer Samples), Virtuosity Drums (Versilian Studios & Karoryfer Samples), tenor saxophone from the Versilian Community Sample Library, Emilyguitar (Karoryfer Samples). Jinx's, Ghost's, Monarch's and Gremlin's instruments are synthesised for the game.",
  },

  /** Choosing a Regular. */
  picker: {
    title: "Choose your Regular",
    portraitAlt: (name: string, species: string) => `${name} the ${species.toLowerCase()}`,
    inStudio: "In the studio",
    comingSoon: (species: string) => `${species} · coming soon`,
    previewYou: "You",
    previewRaise: "Raise to 300",
    previewAllIn: "All in 2,350",
    previewTake: "take 750",
    pot: "Pot",
    previewHint: "Preview a move",
    takesOver: (name: string) => `${name} takes over next hand`,
    playingAs: (name: string) => `Playing as ${name}`,
    lastTime: (name: string) => `Last time: ${name} · looks only`,
    looksOnly: "Looks only · no effect on play",
    houseBand: "House band",
    moveKind: { skill: "Raise · skill", ultimate: "All in · ultimate", win: "Takes the pot · win" },
    preview: "Preview",
    notPlayable: "Not playable yet",
    plays: (holder: string, name: string) => `${holder} plays ${name}`,
    taken: (name: string) => `${name} is taken`,
    selected: "Selected",
    playAs: (name: string) => `Play as ${name}`,
    roster: "The Regulars",
    takenShort: "Taken",
    last: "Last",
    triggerLabel: (name: string) => `Your Regular: ${name}. Change`,
    pick: "Pick a Regular",
    /** The Regulars' own words. Their names stay as they are. */
    chars: Object.fromEntries(CHARACTERS.map((c) => [c.id, {
      species: c.species, role: c.role, instrument: c.instrument, blurb: c.blurb,
      skill: c.skill, ultimate: c.ultimate, win: c.win,
    }])) as Record<CharacterId, CharacterText>,
  },

  /** The big moments on the felt. */
  motion: {
    allIn: "All in!",
    showdown: "Showdown",
    runTwice: "Run it twice",
    runOnce: "Run it once",
    takes: "Takes",
    winner: "Winner",
    abilityAllIn: "All in",
    /** Zip's finishing tape. */
    tape: "ALL IN · ALL IN · ALL IN · ALL IN",
    captionAllIn: (amount: string) => `All in ${amount}`,
    captionRaise: (amount: string) => `Raise to ${amount}`,
    /** Under the winner's name: what they collected. */
    winCaption: (self: boolean, amount: string) => `${self ? "take" : "takes"} ${amount}`,
  },

  /** Names of hands: the stamp at a showdown, the label under your stack,
   * the result card and the hand history. */
  hands: {
    categories: ["High card", "One pair", "Two pair", "Three of a kind", "Straight", "Flush", "Full house", "Four of a kind", "Straight flush"],
    royalFlush: "Royal Flush",
    /** Ranks are numbers, 2 to 14 (the ace). Starting hands use the card
     * faces (AKs, T9o) in every language. */
    pocketPair: (r: number) => `Pocket ${plural(r)}`,
    startingHand: (hi: string, lo: string, suited: boolean) => `${hi}${lo}${suited ? "s" : "o"}`,
    straightFlush: (r: number) => `${RANK_NAME[r]}-High Straight Flush`,
    straightFlushShort: "Straight Flush",
    quads: (r: number) => `Quad ${plural(r)}`,
    fullHouse: (r: number, of: number) => `${plural(r)} Full of ${plural(of)}`,
    fullHouseShort: (r: number) => `${plural(r)} Full`,
    flush: (r: number) => `${RANK_NAME[r]}-High Flush`,
    flushShort: (r: number) => `${face(r)}-High Flush`,
    straight: (r: number) => `${RANK_NAME[r]}-High Straight`,
    straightShort: (r: number) => `${face(r)}-High Straight`,
    set: (r: number) => `Set of ${plural(r)}`,
    trips: (r: number) => `Trip ${plural(r)}`,
    twoPair: (a: number, b: number) => `Two Pair, ${plural(a)} & ${plural(b)}`,
    twoPairShort: (a: number, b: number) => `Two Pair, ${face(a)} & ${face(b)}`,
    pair: (r: number) => `Pair of ${plural(r)}`,
    highCard: (r: number) => `${RANK_NAME[r]} High`,
    uncontested: "Won uncontested — all other players folded",
  },

  /** The club: calls from the rail, the Regulars' dares, throws and Rep. */
  club: {
    streets: { flop: "Flop", turn: "Turn", river: "River" },
    railLabel: "Call it: side bets for Rep, no chips",
    railHelp: (streak: number, bonus: number) => `Right calls earn Rep, not chips. ${streak} in a row: +${bonus}★ more.`,
    callIt: "Call it!",
    redOrBlack: (street: string) => `${street}: red or black?`,
    boardIsOut: "Board is out",
    flopMajority: "Most of the flop's three cards",
    streetQ: (street: string) => `${street}?`,
    boardsOut: "Board's out",
    red: "Red",
    black: "Black",
    whoTakesPot: "Who takes the pot?",
    potQ: "Pot?",
    takesPot: (name: string) => `${name} takes the pot`,
    inARow: (n: number) => ` · ${n} in a row`,
    /** The pop when Rep comes in: "Called it! +1★". */
    awards: { "Called it": "Called it", "On a roll": "On a roll", "Dare done": "Dare done" } as Record<string, string>,
    awardPop: (reason: string, amount: number) => `${reason}! +${amount}★`,
    dareAria: (patron: string, title: string, rep: number) => `${patron}'s dare: ${title}. ${rep} Rep.`,
    dareKicker: (patron: string): ReactNode => <>{patron}&rsquo;s dare</>,
    doneBy: (names: string) => `Done by ${names}!`,
    quote: (line: string) => `“${line}”`,
    dares: Object.fromEntries(DARES.map((d) => [d.id, { title: d.title, line: d.line }])) as Record<DareId, { title: string; line: string }>,
    faceUp: "Face up: the table can see your cards",
    turning: "Turning them over…",
    showForDare: (rep: number) => `Show them · dare +${rep}★`,
    showCards: "Show your cards",
    rabbitHint: "See the cards that would have come. Just for fun: the hand is over.",
    rabbit: "Rabbit hunt",
    repTitle: "Tonight’s Rep",
    repHelp: "Rep is for bragging, never chips. Earn it by doing the Regular’s dare on the wall, or by calling cards and pots from the rail once you’ve folded. Tap someone’s picture to throw them a rose, or a tomato.",
    repTonight: (rep: number, title: string) => `${rep} Rep tonight · ${title}`,
    titles: { royalty: "Club royalty", legend: "Rail legend", sharp: "Card sharp", regular: "Regular", new: "New face" } as Record<RepTier, string>,
    throwAt: (name: string) => `Throw something at ${name}`,
    throwMenu: (name: string) => `Throw at ${name}`,
    throwHint: "Hold to keep throwing",
    throws: Object.fromEntries(Object.entries(THROW_LABELS).map(([k, v]) => [k, v.name])) as Record<ThrowItem, string>,
  },

  /** The owner's page: who's played. */
  owner: {
    justNow: "just now",
    minAgo: (n: number) => `${n} min ago`,
    hAgo: (n: number) => `${n} h ago`,
    dAgo: (n: number) => `${n} d ago`,
    error: (status: number) => `Error ${status}`,
    unreachable: "Couldn't reach the server.",
    eyebrow: "Felt · owner only",
    title: "Who’s played",
    summary: (players: number, week: number, now: number) =>
      `${players} ${players === 1 ? "player" : "players"} · ${week} played this week · ${now} at a table now`,
    refresh: "Refresh",
    key: "Owner key",
    open: "Open",
    memoryWarning: "Not saved permanently yet: this list starts over whenever the server restarts. Add the Upstash keys on the server to keep it.",
    players: "Players",
    none: "Nobody yet. Players show up here as soon as they open or join a table.",
    cols: {
      name: "Name", where: "Where", device: "Device", last: "Last played", time: "Time played",
      tables: "Tables", hands: "Hands", net: "Net", lastTable: "Last table",
    },
    first: (when: string) => `First: ${when}`,
    playingNow: "At a table now",
    duration: (h: number, m: number) => (h ? `${h} h ${m} min` : m ? `${m} min` : "under 1 min"),
    /** From the device's clock setting; `zone` is the time zone's own name. */
    cityTime: (clock: { city: string; zone: string }) => `${clock.city} time`,
    from: (site: string) => `Came from ${site}`,
    ownNetwork: "Your own network",
    lookUp: "Look up the city and internet provider on ipinfo.io",
    otherPlaces: (n: number) => (n === 1 ? "1 other place" : `${n} other places`),
    sameConnection: (names: string[], more: number) => `Same connection as ${names.join(", ")}${more ? ` and ${more} more` : ""}`,
    browser: (name: string) => name,
    recently: "Recently",
    noTables: "No tables opened yet.",
    privacy: "Players are counted by the name they type, ignoring capitals and spaces. The country comes from their internet address and the city from their device’s clock, so treat both as a rough guide: a VPN changes the first. Tap an address to look it up on ipinfo.io. Addresses and devices are forgotten 30 days after someone last plays.",
    opened: "opened",
    joined: "joined",
  },
};

export type Dict = typeof en;
