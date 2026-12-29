import { DARES, REP_TITLES, type RepTier } from "@/lib/club";
import { CHARACTERS } from "@/lib/characters";
import { DICTS } from "./index";
import type { Lang } from "./lang";

/**
 * The server speaks English: errors, toasts, the table's system lines in the
 * chat, hand descriptions. Players at one table can read different
 * languages, so the server keeps one wording and each client translates what
 * it receives. Anything not recognised is shown as sent.
 *
 * tests/lib/i18nMessages.test.ts reads the server's source for every message
 * it can send and fails if one isn't translated here, so a new message can't
 * slip through in English.
 */

type Rule = [RegExp, (m: RegExpExecArray, lang: Lang) => string];

const ZH_EXACT: Record<string, string> = {
  // Connection and rate limits
  "Something went wrong.": "出了点问题，请再试一次。",
  "You're sending messages too fast.": "消息发得太快了，歇口气再说。",
  "Too many requests. Slow down a little.": "操作太频繁了，慢一点。",
  "Slow down a little.": "慢一点。",
  "You are not in a room.": "你不在任何房间里。",
  "Not linked to a player in this room.": "你还没有作为玩家加入这个房间。",
  "The connection dropped before the host answered — ask again.": "房主回复前连接断开了——请重新申请。",

  // Rooms and seats
  "Room not found.": "找不到这张牌桌。",
  "This room isn't accepting new players while a hand is in progress.": "牌局进行中，暂不接受新玩家加入。",
  "This table is full.": "这桌已经坐满了。",
  "That name is already taken at this table.": "这个名字在本桌已经有人用了。",
  "That seat doesn't exist.": "没有这个座位。",
  "You're not in this room.": "你不在这个房间里。",
  "You're already in that seat.": "你已经坐在这个位子上了。",
  "You can change seats once this hand is over.": "这手牌打完就能换座位。",
  "That seat is already taken.": "这个座位已经有人了。",
  "That seat is being kept for someone else.": "这个座位留给别人了。",
  "They're already in that seat.": "对方已经坐在那儿了。",
  "They're leaving after this hand.": "对方打完这手就走了。",
  "The host isn't asking any more.": "房主已经不打算换了。",
  "You're already at this table.": "你已经在这张牌桌上了。",
  "That character isn't available.": "这个角色暂时不能选。",
  "Only the room host can do that.": "只有房主能这么做。",
  "Blinds can only be changed between hands.": "盲注只能在两手牌之间修改。",
  "Player not found in this room.": "这个房间里找不到该玩家。",
  "Player not found.": "找不到该玩家。",
  "Can't remove a player while a hand is in progress — wait until the hand finishes.": "牌局进行中不能移除玩家——等这一手打完再说。",
  "Minimum buy-in can't be more than the maximum buy-in.": "最低买入不能高于最高买入。",
  "The host removed you from this table.": "你被房主请出了牌桌。",
  "Your seat was moved to another browser or device, with the host's approval.": "经房主同意，你的座位已转到另一个浏览器或设备上。",

  // G-Money's strategist
  "The strategist is for G-Money only.": "军师只听 G总 的。",
  "Someone else has the strategist at this table.": "这桌的军师已经跟了别人。",
  "The strategist isn't on.": "军师还没出山。",
  "With other people at the table, the strategist only comes in with a tag they can all see.": "桌上还有别人时，军师出山会挂上大家都看得到的牌子。",
  "Someone's sat down, so the strategist has stepped out.": "有人入座，军师先退下了。",
  "The strategist joins in from the next hand.": "军师从下一手牌开始出主意。",
  "The strategist lost the thread. It'll be back next turn.": "军师一时没想明白，下一轮再说。",
  "That turn is over.": "这一轮已经过去了。",

  // AI players
  "Pick Easy, Medium or Hard.": "请选择难度：简单、普通或困难。",
  "Every Regular is already playing at this table.": "所有常客都已经在这桌上了。",
  "That player isn't an AI player.": "这位不是 AI 玩家。",
  "AI players can't be the host.": "AI 玩家不能当房主。",
  "That name belongs to an AI player at this table. Pick another name.": "本桌的 AI 玩家已经用了这个名字，换一个吧。",
  "A table with AI players needs at least one person playing to deal.": "有 AI 玩家的牌桌，至少要有一位真人参与这手牌才能发牌。",
  "AI player": "AI 玩家",

  // The Back Room
  "There's no such game in the Back Room.": "没有这一场对决。",
  "That table's in the Back Room: one person at a time.": "那桌是单挑局，一次只坐一个人。",
  "You can't do that in the Back Room.": "单挑局里不能这么做。",
  "That's who you're playing against. Pick another Regular.": "那是你的对手，换个常客吧。",
  "AI player rebuy": "AI 玩家重新买入",

  // Blinds (shared with the create form and room settings)
  "Enter a whole number.": "请输入整数。",
  "Must be a whole number.": "必须是整数。",
  "Must be greater than zero.": "必须大于零。",
  "Big blind must be at least the small blind.": "大盲不能小于小盲。",

  // Hands
  "A hand is already in progress.": "这一手已经开始了。",
  "It's not your turn.": "还没轮到你。",
  "Invalid action.": "现在不能这样操作。",
  "Unknown action.": "未知操作。",
  "A bet/raise requires a numeric amount.": "下注或加注需要填写数额。",
  "Bets are in whole chips.": "下注必须是整数筹码。",
  "No bet/raise is available.": "现在不能下注或加注。",
  "Invalid bet/raise amount.": "下注数额无效。",
  "Waiting for all seated players to reconnect.": "等待所有入座玩家重新连线。",
  "Needs 2 players with chips.": "至少需要两位有筹码的玩家才能开局。",
  "Can't choose right now.": "现在还不能选。",
  "There's no run-it decision to make right now.": "现在不需要选择发几次牌。",
  "You're not one of the players deciding this.": "这个不由你来选。",
  "Running it twice.": "发两次牌。",
  "Running it once.": "发一次牌。",

  // Buy-ins
  "Buy-in amount must be a positive number.": "买入数量必须是正数。",
  "You already have a pending buy-in request.": "你已经有一个待批准的买入申请了。",
  "Additional buy-ins are disabled for this room.": "本桌不允许追加买入。",
  "Request your initial buy-in first.": "请先申请首次买入。",
  "You've already bought in. Use \"Request more chips\" instead.": "你已经买入过了，请改用“申请补充筹码”。",
  "Buy-in request not found.": "找不到这条买入申请。",
  "This request has already been resolved.": "这条申请已经处理过了。",
  "Applies at the start of the next hand": "下一手开始时生效",

  // Seat requests
  "The host declined the request.": "房主拒绝了这个申请。",
  "No one at this table has that name.": "本桌没有叫这个名字的玩家。",
  "Someone has already asked for that seat — wait for the host to answer.": "已经有人申请这个座位了——等房主回复吧。",
  "Too many seat requests are waiting at this table. Try again in a moment.": "本桌待处理的座位申请太多了，稍后再试。",
  "That seat request is no longer waiting.": "这个座位申请已经失效了。",
  "Only the room host can answer that.": "只有房主能处理这个申请。",
  "That seat was removed from the table — you can join under that name now.": "那个座位已被移除——现在可以用这个名字加入了。",
  // The host's ready-made reasons (SeatClaimRequests sends these in English).
  "I couldn't confirm it's really you — message me first.": "没法确认是你本人——先私信我一下。",
  "That player is still at the table.": "那位玩家还在桌上。",
  "Please join under a different name.": "请换个名字加入。",

  // Chat
  "Message can't be empty.": "消息不能为空。",

  // The club
  "Calls open once a hand is dealt.": "发牌后才能开始竞猜。",
  "You're playing this hand. Calls are for the rail.": "你正在打这手牌，竞猜是留给场边观众的。",
  "Call red or black.": "猜红还是黑。",
  "No more cards to come.": "已经没有牌要发了。",
  "You've already called this one.": "这一轮你已经猜过了。",
  "The cards are face up. Calls on the pot are closed.": "牌已经亮开，底池竞猜截止了。",
  "Pick a player who's still in the hand.": "选一位还在牌局里的玩家。",
  "You've already called this pot.": "这个底池你已经猜过了。",
  "That isn't a call.": "这不是有效的竞猜。",
  "Only the winner of an uncontested pot can show, before the next deal.": "只有不战而胜的赢家，才能在下一手发牌前亮牌。",
  "No cards to show.": "没有可以亮的牌。",
  "Nothing to hunt: the board's out, or the hand isn't over.": "没牌可看：公共牌已经发完了，或者这手还没结束。",
  "The deck's gone. No rabbit this time.": "牌堆空了，这次看不成了。",
  "That can't be thrown.": "这个不能扔。",
  "Only G-Money can make it rain.": "只有G总能撒钱。",
  "Only Cindy can scatter blossoms.": "天女散花，只有Cindy仙子会。",
  "They're not at the table.": "对方不在桌上。",
  "Not at yourself.": "别扔自己呀。",

  // G-Money and Cindy
  "No G-Money passcode is set on this server (OWNER_KEY), so Tycoon, the assistant, the Back Room and GTO Academy stay locked.": "这台服务器还没设置G总口令（OWNER_KEY），所以Tycoon、军师、单挑常客和GTO学院都还锁着。",

  // GTO Academy
  "GTO Academy is locked. It's G-Money's for now.": "GTO 学院还没开放，目前是G总专属。",
  "Pick at least one opponent.": "至少选一位对手。",
  "That's not a table at the Academy.": "这不是学院的牌桌。",
  "That decision's too long ago to go back to.": "那个决定太久了，回不去了。",
  "That doesn't look like a decision.": "这不像是一个决定。",
  "Your record couldn't be fetched just now. Try again in a moment.": "暂时取不到你的记录，过一会儿再试。",
  "That's a practice table at the Academy: one person at a time.": "这是学院的练习桌，一次只坐一个人。",
  "You can't do that at the Academy.": "在学院里不能这么做。",
  "That name is reserved. Pick another one.": "这个名字已被保留，换一个吧。",
  "That's not the G-Money passcode.": "口令不对。G总的位子，可不是谁都能坐的。",
  "That name is G-Money's. Enter the passcode, or pick another name.": "这个名字是G总专属。输入口令，或者换个名字。",
  "That's not Cindy's passcode.": "口令不对。仙女可不是谁都能当的。",
  "That name is Cindy's. Enter the passcode, or pick another name.": "这个名字是Cindy仙子专属。输入口令，或者换个名字。",

  // The owner's page
  "GET only.": "仅支持 GET 请求。",
  "This page is off. Add an OWNER_KEY setting on the server to turn it on.": "这个页面还没开启。在服务器上设置 OWNER_KEY 即可开启。",
  "Wrong key.": "密钥不对。",
  "Too many wrong tries. Wait ten minutes, then try again.": "输错太多次了。过十分钟再试吧。",
};

/** A mission's English title, lower-cased the way the server's news line has it, to its Chinese. */
const DARE_BY_LOWER = new Map(DARES.map((d) => [d.title.toLowerCase(), d.id]));
const TIER_BY_TITLE = new Map(Object.entries(REP_TITLES).map(([tier, title]) => [title, tier as RepTier]));

/** A Regular's name, as an AI player wears it ("Riot", or "Riot 2"). */
const REGULAR_NAME = `(?:${CHARACTERS.map((c) => c.name).join("|")})(?: \\S+)?`;

const ZH_RULES: Rule[] = [
  // Toasts and the table's chat lines
  [/^(.+) joined the table\.?$/, (m) => `${m[1]} 加入了牌桌`],
  // Before "left the table", which would otherwise take this one.
  [/^(.+) is out of chips and left the table$/, (m) => `${m[1]} 输光了筹码，离开了牌桌`],
  [/^(.+) sat down as an AI player$/, (m) => `${m[1]} 作为 AI 玩家入座了`],
  [/^(.+) opens the second case: ([\d,]+) more$/, (m) => `${m[1]} 打开了第二箱：又是 ${m[2]} 筹码`],
  [/^(.+) is out of chips and bought back in for ([\d,]+) chips$/, (m) => `${m[1]} 输光了筹码，重新买入了 ${m[2]} 筹码`],
  [/^The host removed (.+)$/, (m) => `房主请走了 ${m[1]}`],
  [/^(.+) will change seats after this hand$/, (m) => `${m[1]} 打完这手就换座位`],
  [/^(.+) put the strategist away$/, (m) => `${m[1]} 请军师退下了`],
  [/^Practice table: (.+) is playing with the strategist$/, (m) => `练习局：${m[1]} 带着军师`],
  [/^(.+) would rather stay put\.$/, (m) => `${m[1]} 不想换座位。`],
  [/^(.+) is staying$/, (m) => `${m[1]} 不走了`],
  [/^(.+) will leave after this hand$/, (m) => `${m[1]} 打完这手就走`],
  [/^(.+) will change Regulars after this hand, so (.+) can be (.+)$/, (m) => `${m[1]} 打完这手就换个常客，把 ${m[3]} 让给 ${m[2]}`],
  [new RegExp(`^(.+) is now (${REGULAR_NAME}), so (.+) can be (.+)$`), (m) => `${m[1]} 换成了 ${m[2]}，把 ${m[4]} 让给了 ${m[3]}`],
  [new RegExp(`^(.+) is now (${REGULAR_NAME})$`), (m) => `${m[1]} 换成了 ${m[2]}`],
  [/^(.+) left the table\.?$/, (m) => `${m[1]} 离开了牌桌`],
  [/^Blinds are up: ([\d,]+) \/ ([\d,]+)$/, (m) => `涨盲了：${m[1]} / ${m[2]}`],
  [/^(.+) reconnected\.$/, (m) => `${m[1]} 回来了`],
  [/^(.+) disconnected\.$/, (m) => `${m[1]} 掉线了`],
  [/^(.+) took a seat$/, (m) => `${m[1]} 入座了`],
  [/^(.+) changed seats$/, (m) => `${m[1]} 换了个座位`],
  [/^(.+) moved to another device$/, (m) => `${m[1]} 换了台设备`],
  [/^(.+)'s ([\d,]+) chip buy-in was approved$/, (m) => `${m[1]} 的 ${m[2]} 筹码买入已批准`],
  [/^(.+)'s ([\d,]+) chip buy-in was rejected$/, (m) => `${m[1]} 的 ${m[2]} 筹码买入被拒绝了`],
  [/^The host declined your ([\d,]+) chip buy-in\.$/, (m) => `房主拒绝了你 ${m[1]} 筹码的买入申请。`],
  [/^Buy-in approved — your ([\d,]+) chips are added at the start of the next hand\.$/, (m) => `买入已批准——${m[1]} 筹码会在下一手开始时到账。`],
  [/^Buy-in approved — ([\d,]+) chips added to your stack\.$/, (m) => `买入已批准——${m[1]} 筹码已到账。`],
  [/^(.+) went rabbit hunting\.$/, (m) => `${m[1]} 看了看后面的牌`],
  [/^(.+) made (.+) \(★(\d+)\)$/, (m, lang) => {
    const tier = TIER_BY_TITLE.get(m[2]);
    return tier ? `${m[1]} 晋升为「${DICTS[lang].club.titles[tier]}」（★${m[3]}）` : m[0];
  }],
  [/^(.+) cleared the mission: (.+) \(\+(\d+)★\)$/, (m, lang) => {
    const id = DARE_BY_LOWER.get(m[2]);
    return id ? `${m[1]} 完成了任务：${DICTS[lang].club.dares[id].title}（+${m[3]}★）` : m[0];
  }],
  [/^(.+) is on fire: (\d+) pots in a row\. Win the next one to put it out \(\+(\d+)★\)$/, (m) => `${m[1]} 手感火热：连赢 ${m[2]} 个底池。赢下一手就能灭火（+${m[3]}★）`],
  [/^(.+) put out (.+)'s fire$/, (m) => `${m[1]} 终结了 ${m[2]} 的连胜`],

  // Errors with a value in them
  [/^Small blind: (.+)$/, (m, lang) => `小盲：${translateMessage(m[1], lang)}`],
  [/^Big blind: (.+)$/, (m, lang) => `大盲：${translateMessage(m[1], lang)}`],
  [/^Must be at most ([\d,]+)\.$/, (m) => `不能超过 ${m[1]}。`],
  [/^Turn time limit must be between (\d+) and (\d+) seconds\.$/, (m) => `行动时限须在 ${m[1]} 到 ${m[2]} 秒之间。`],
  [/^Minimum buy-in is ([\d,]+) chips\.$/, (m) => `最低买入 ${m[1]} 筹码。`],
  [/^Maximum buy-in is ([\d,]+) chips\.$/, (m) => `最高买入 ${m[1]} 筹码。`],
  [/^Minimum raise is to ([\d,]+)\.$/, (m) => `最少要加注到 ${m[1]}。`],
  [/^Cannot bet more than your stack \(([\d,]+)\)\.$/, (m) => `下注不能超过你的筹码（${m[1]}）。`],
  [/^Action ".+" is not legal right now\.$/, () => "现在不能这样操作。"],
  [/^(.+) is a limited edition, and it isn't yours to play\.$/, (m) => `${m[1]} 是限量角色，你还没有解锁。`],
  [/^(.+) is already playing at this table\. Pick another Regular\.$/, (m) =>
    m[1] === "That Regular" ? "这位常客已经在这桌上了，换一位吧。" : `${m[1]} 已经在这桌上了，换一位常客吧。`],
  [/^Couldn't read the player log: (.+)$/, (m) => `读取玩家记录失败：${m[1]}`],
];

/** A message from the server (or shared code), in the reader's language. */
export function translateMessage(text: string, lang: Lang): string {
  if (lang === "en" || !text) return text;
  const exact = ZH_EXACT[text];
  if (exact) return exact;
  for (const [pattern, render] of ZH_RULES) {
    const m = pattern.exec(text);
    if (m) return render(m, lang);
  }
  return text;
}

/** Whether a notice (as the server words it) is a line in the chat as well,
 * so somebody reading the chat needn't be told twice. Most aren't: who's back,
 * who left, when your chips arrive. */
export function isInChatToo(notice: string): boolean {
  return /^(.+ joined the table\.|The host removed .+)$/.test(notice);
}

/** A chat line as this reader sees it: one of the ready-made ones (chat.quick)
 * reads in their own language, whoever sent it; anything else is as typed. */
export function translateTalk(text: string, lang: Lang): string {
  for (const dict of Object.values(DICTS)) {
    const at = dict.chat.quick.indexOf(text);
    if (at >= 0) return DICTS[lang].chat.quick[at] ?? text;
  }
  return text;
}

const RANK_OF_LABEL: Record<string, number> = { Jack: 11, Queen: 12, King: 13, Ace: 14 };
const rankOf = (label: string) => RANK_OF_LABEL[label] ?? Number(label);

/** The evaluator's description of a hand ("Full House, Kings full of 7s"),
 * in the reader's language, worded like every other hand name in the game. */
export function translateHand(description: string, lang: Lang): string {
  if (lang === "en" || !description) return description;
  const h = DICTS[lang].hands;
  const forms: [RegExp, (m: RegExpExecArray) => string][] = [
    [/^Royal Flush$/, () => h.royalFlush],
    [/^Straight Flush, (\w+) high$/, (m) => h.straightFlush(rankOf(m[1]))],
    [/^Four of a Kind, (\w+)s$/, (m) => h.quads(rankOf(m[1]))],
    [/^Full House, (\w+)s full of (\w+)s$/, (m) => h.fullHouse(rankOf(m[1]), rankOf(m[2]))],
    [/^Flush, (\w+) high$/, (m) => h.flush(rankOf(m[1]))],
    [/^Straight, (\w+) high$/, (m) => h.straight(rankOf(m[1]))],
    [/^Three of a Kind, (\w+)s$/, (m) => h.trips(rankOf(m[1]))],
    [/^Two Pair, (\w+)s and (\w+)s$/, (m) => h.twoPair(rankOf(m[1]), rankOf(m[2]))],
    [/^Pair of (\w+)s$/, (m) => h.pair(rankOf(m[1]))],
    [/^High Card, (\w+)$/, (m) => h.highCard(rankOf(m[1]))],
    [/^Won uncontested — all other players folded$/, () => h.uncontested],
  ];
  for (const [pattern, render] of forms) {
    const m = pattern.exec(description);
    if (m) return render(m);
  }
  return description;
}
