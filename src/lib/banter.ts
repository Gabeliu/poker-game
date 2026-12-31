import type { HouseId } from "./characters";
import type { Lang } from "./i18n";

/**
 * What the Regulars say when the server plays them: a line over their
 * picture now and then, about what the whole table just saw. The server
 * picks who speaks, about what, and which line (by number); each player
 * reads it in their own language from here.
 *
 * Nothing here may ever hint at cards: a line for going all in is the same
 * with aces or nothing, and a pot taken without a showdown stays a secret.
 */

export const BANTER_KINDS = [
  /** Sitting down. */
  "sit",
  /** Won a big pot at a showdown. */
  "win",
  /** Everyone folded to them. (Never says what they had.) */
  "steal",
  /** Lost a big pot. */
  "lose",
  /** Just moved all in. (Never says how they feel about it.) */
  "allin",
  /** Hit by something they'd rather not be hit by. */
  "hit",
  /** Something nice came their way. */
  "gift",
  /** Iced: cools them off. */
  "ice",
  /** Wound right up: see AiMood "steaming". */
  "steaming",
  /** A few drinks in: see AiMood "merry". */
  "merry",
  /** Someone took a pot off them and turned their cards over. */
  "shown",
  /** Throwing something back. */
  "back",
  /** Out of chips and leaving. */
  "bust",
  /** Out of chips and buying back in. */
  "rebuy",
] as const;
export type BanterKind = (typeof BANTER_KINDS)[number];

/** One line, sent to the table on its own ("club:banter"): never part of
 * the room's state or the chat log. */
export interface Banter {
  id: string;
  /** The AI player speaking. */
  from: string;
  character: HouseId;
  kind: BanterKind;
  /** Which of its lines for this. */
  n: number;
  at: number;
}

type Line = readonly [en: string, zh: string];
type Lines = Record<BanterKind, readonly Line[]>;

const LINES: Record<HouseId, Lines> = {
  ace: {
    sit: [["Ladies and gentlemen: me.", "女士们先生们，鄙人登场。"], ["Is that light on me? Good.", "灯光打我这儿了？很好。"]],
    win: [["Hold your applause. No, don't.", "掌声先留着。算了，别留。"], ["And that's the show, folks!", "演出到此，圆满结束！"]],
    steal: [["A magician never tells.", "魔术师从不揭秘。"], ["Nothing up my sleeve. Honest.", "袖子里什么都没有，真没有。"]],
    lose: [["Every show needs a tragedy.", "好戏嘛，总得有一出悲剧。"], ["That trick usually works.", "这招平时很灵的。"]],
    allin: [["Drumroll, please.", "鼓点，走起。"], ["For my next trick: everything.", "下一个节目：全部身家。"]],
    hit: [["The suit! Not the suit!", "西装！别弄脏我的西装！"], ["Critics. Always critics.", "又是剧评人。"]],
    gift: [["For me? You shouldn't have. Do it again.", "给我的？太客气了，再来一个。"], ["Finally, an audience with taste.", "总算来了个有品位的观众。"]],
    ice: [["Cool. As ever.", "一如既往地冷静。"], ["A pause, for effect.", "此处停顿，营造气氛。"]],
    steaming: [["I will NOT be upstaged!", "谁也别想抢我的戏！"], ["The gloves are coming off.", "手套一摘，动真格的。"]],
    merry: [["Encore! Encore for everyone!", "返场！全员返场！"], ["Which one of you is the real dealer?", "你们哪个才是真荷官？"]],
    shown: [["You did that with THAT?", "就凭这手牌？"], ["Now that's showmanship.", "这才叫舞台效果。"]],
    back: [["Catch, darling.", "接好了，亲爱的。"], ["Audience participation!", "观众互动环节！"]],
    bust: [["Curtain.", "落幕。"], ["Exit, stage left.", "容我退场。"]],
    rebuy: [["The show must go on.", "戏比天大，接着演。"], ["Second act!", "第二幕！"]],
  },
  shark: {
    sit: [["Evening.", "晚上好。"], ["Take your time. I will.", "慢慢来，我不急。"]],
    win: [["Patience.", "耐心。"], ["I saw that coming an hour ago.", "一小时前我就料到了。"]],
    steal: [["Wise.", "明智。"], ["You'll wonder about that one.", "这手牌，够你琢磨一阵子。"]],
    lose: [["Noted.", "记下了。"], ["I can wait.", "我等得起。"]],
    allin: [["All of it.", "全部。"], ["The water's deep here.", "这里水很深。"]],
    hit: [["I'll remember that.", "我会记住的。"], ["Hm. You.", "嗯，是你。"]],
    gift: [["Appreciated.", "谢了。"], ["Nobody's done that before.", "还是头一回有人这样。"]],
    ice: [["Warm, actually.", "还挺暖和。"], ["I grew up colder.", "我老家更冷。"]],
    steaming: [["Now you have my attention.", "行，你引起我的注意了。"], ["I smell blood.", "我闻到血腥味了。"]],
    merry: [["I love all of you. Quietly.", "我爱你们。这话别外传。"], ["The room is swimming. I approve.", "满屋子都在游，挺好。"]],
    shown: [["I'll have that back.", "这笔，我会拿回来。"], ["Thank you. Useful.", "谢谢，很有用。"]],
    back: [["Yours, I think.", "这是你的吧。"], ["Returned.", "还你。"]],
    bust: [["The tide goes out.", "退潮了。"], ["Another night.", "改天再来。"]],
    rebuy: [["Again.", "再来。"], ["The tide comes back.", "又涨潮了。"]],
  },
  jinx: {
    sit: [["Guess what I'm thinking! Wrong.", "猜我在想什么？错！"], ["Hi! Bye! Hi again!", "嗨！拜拜！嗨，又见面啦！"]],
    win: [["I meant to do that. I think.", "我是故意的！应该是吧。"], ["Wait, I won? Of course I won!", "等等，我赢了？当然是我赢！"]],
    steal: [["Even I don't know what I had!", "连我都不知道自己拿了啥！"], ["Was it a joker? Was it?", "是小丑牌吗？是吗？"]],
    lose: [["Plot twist!", "剧情反转！"], ["In another colour, I won that.", "换个颜色，赢的就是我了。"]],
    allin: [["Heads: all in. Tails: also all in.", "正面全下，反面也全下。"], ["I had a dream about this!", "这一幕我梦见过！"]],
    hit: [["Ooh, that's my colour now!", "哇，我现在就是这个色！"], ["Do it again, but sideways.", "再来一次，这次横着扔。"]],
    gift: [["I'll treasure it for nine seconds.", "我会好好珍藏它，九秒钟。"], ["You like me! Or it's a trap!", "你喜欢我！要么就是陷阱！"]],
    ice: [["I've gone blue. Look! Blue!", "我变蓝了！看！蓝的！"], ["Brain freeze. Best one yet.", "脑子冻住了！爽！"]],
    steaming: [["I can't stop changing colour!", "变色停不下来啦！"], ["No plan! NO PLAN!", "没有计划！完全没有！"]],
    merry: [["There are two of you. Raise both!", "怎么有两个你？都加注！"], ["The cards are winking at me.", "牌在冲我眨眼。"]],
    shown: [["Ha! I respect it! I hate it!", "哈！佩服！气死我了！"], ["That's MY trick!", "那可是我的招！"]],
    back: [["Think fast!", "看招！"], ["I closed my eyes for this one!", "我可是闭着眼扔的！"]],
    bust: [["Poof!", "噗！变没了！"], ["I was never here.", "我压根没来过。"]],
    rebuy: [["Ta-da! I'm back!", "当当当当！我又回来啦！"], ["New chips, new me, new me!", "新筹码，新的我，再来一个新的我！"]],
  },
  ghost: {
    sit: [["You won't notice me.", "你不会发现我的。"], ["Quiet table. Good.", "这桌挺安静，真好。"]],
    win: [["Shh.", "嘘。"], ["It was dark. You couldn't have known.", "太暗了，不怪你。"]],
    steal: [["Not a word.", "别声张。"], ["Some things stay in the dark.", "有些事，就留在暗处吧。"]],
    lose: [["So it goes.", "也罢。"], ["The lamp flickers.", "灯闪了一下。"]],
    allin: [["Lights out.", "熄灯。"], ["Into the lamp, then.", "那就扑向灯火吧。"]],
    hit: [["That went right through me.", "从我身上穿过去了。"], ["Please don't.", "请别这样。"]],
    gift: [["Oh. Thank you.", "哦，谢谢你。"], ["That's kind. Nobody sees me, usually.", "你真好。平时没人看得见我。"]],
    ice: [["I didn't feel it.", "没感觉。"], ["The night's cold anyway.", "夜里本来就冷。"]],
    steaming: [["You've woken something.", "有东西，被你吵醒了。"], ["I would stop now.", "换作是我，就停手了。"]],
    merry: [["The lamp is so beautiful.", "那盏灯真美。"], ["I told someone my name once.", "我的名字，只告诉过一个人。"]],
    shown: [["I see.", "原来如此。"], ["You didn't have to turn on the light.", "其实，不用开灯的。"]],
    back: [["Boo.", "吓你一下。"], ["You dropped this.", "你东西掉了。"]],
    bust: [["I was barely here.", "反正，也没人注意到我。"], ["Leave the lamp on.", "给我留盏灯。"]],
    rebuy: [["Still here.", "我还在。"], ["You can't get rid of a ghost.", "幽灵是赶不走的。"]],
  },
  riot: {
    sit: [["WHO'S BUYING? I'm buying!", "谁请客？我请！"], ["Turn it UP!", "音响给我开大！"]],
    win: [["DRINKS ARE ON ME!", "酒钱算我的！"], ["LOUDER! I can't hear you!", "大声点！听不见！"]],
    steal: [["Too loud for ya?", "嫌我吵？"], ["RUN! Ha ha!", "跑吧！哈哈！"]],
    lose: [["That one stings. AGAIN!", "真疼！再来！"], ["Who moved my chips?!", "谁动了我的筹码？！"]],
    allin: [["EVERYTHING! NOW!", "全上！现在就上！"], ["Hold my drumsticks!", "帮我拿着鼓槌！"]],
    hit: [["OH, IT'S ON!", "好啊，来啊！"], ["You want a food fight? FOOD FIGHT!", "想互相扔吃的？来啊！"]],
    gift: [["Get over here, you!", "过来，抱一个！"], ["You're my favourite tonight!", "今晚我就喜欢你！"]],
    ice: [["Okay, OKAY. I'm calm.", "行行行，我冷静，我冷静。"], ["Brr! Cheap shot!", "嘶！玩阴的是吧！"]],
    steaming: [["I'M NOT MAD, YOU'RE MAD!", "我没生气！你才生气！"], ["QUILLS UP!", "刺都给我竖起来！"]],
    merry: [["Everybody dance on the table!", "都给我上桌子跳舞！"], ["I'm buying the whole BAR!", "今晚酒吧我包场！"]],
    shown: [["YOU LITTLE LIAR! I love it!", "好你个小骗子！我太爱了！"], ["Oh, that's going on a poster!", "这必须印成海报！"]],
    back: [["HEADS UP!", "当心脑袋！"], ["EAT THIS!", "吃我一招！"]],
    bust: [["WORTH IT!", "值了！"], ["Best night ever! I'm broke!", "今晚太爽了！我破产了！"]],
    rebuy: [["ROUND TWO!", "第二回合！"], ["You thought I was DONE?", "以为我玩完了？"]],
  },
  monarch: {
    sit: [["You may continue.", "诸位请继续。"], ["I've already read this table.", "这一桌，我已经看透了。"]],
    win: [["As planned.", "一切按计划进行。"], ["Eleven moves ago, in fact.", "其实，十一步之前就定了。"]],
    steal: [["You chose correctly. Probably.", "你选对了。大概吧。"], ["I'd tell you, but I won't.", "本可以告诉你，可我偏不。"]],
    lose: [["A gambit. Obviously.", "弃子罢了，看不出来吗？"], ["The variance was noted.", "这点运气成分，我记下了。"]],
    allin: [["Check.", "将军。"], ["Your move. Do take a seat.", "该你走了，请坐稳。"]],
    hit: [["This is velvet.", "这可是天鹅绒。"], ["How very predictable of you.", "你还真是一点都不难猜。"]],
    gift: [["Tribute. Naturally.", "进贡？应该的。"], ["You have better manners than the rest.", "你比他们有教养。"]],
    ice: [["Refreshing. Next.", "挺提神。下一位。"], ["I requested it, actually.", "其实是我点的。"]],
    steaming: [["Pawns. All of you. PAWNS.", "小卒！全是小卒！"], ["I am perfectly composed!", "我冷静得很！"]],
    merry: [["I shall knight the ashtray.", "来人，封这烟灰缸为骑士。"], ["Who let the queen drive?", "谁让王后开车的？"]],
    shown: [["Crude. Effective. Crude.", "粗鄙。管用。但还是粗鄙。"], ["I calculated that. Out loud, now.", "我早算到了，只是没说。"]],
    back: [["Your reply, sir or madam.", "一点回礼，请笑纳。"], ["Do hold still.", "请别动。"]],
    bust: [["The king tips over. How dull.", "王倒了。没意思。"], ["I resign. Graciously.", "我认输，输得很优雅。"]],
    rebuy: [["Set up the board again.", "重新摆棋。"], ["A longer game, then.", "那就来一盘长的。"]],
  },
  zip: {
    sit: [["Hi hi hi! Deal deal deal!", "嗨嗨嗨！发牌发牌！"], ["Did I miss a hand? Did I?", "我没错过吧？没错过吧？"]],
    win: [["Did you SEE that? Again!", "看见没看见没？再来！"], ["First place! Is there a second?", "第一名！第二名在哪呢？"]],
    steal: [["Too slow!", "太慢啦！"], ["Zoom! Thanks!", "嗖！谢啦！"]],
    lose: [["Shake it off, shake it off!", "甩甩毛，没事没事！"], ["Best of three? Five? Ninety?", "三局两胜？五局？九十局？"]],
    allin: [["Ready, set, GO!", "预备，跑！"], ["I can't look! Go go go!", "我不敢看！快快快！"]],
    hit: [["Hey! I was sitting here!", "喂！我坐得好好的！"], ["Is this a game? I like games!", "这是游戏吗？我爱游戏！"]],
    gift: [["For ME? Best day!", "给我的？今天太棒了！"], ["My tail's going to knock the chips over!", "我尾巴要把筹码扫翻了！"]],
    ice: [["Cold nose! COLD NOSE!", "鼻子冰！鼻子好冰！"], ["Slowing down. Slowing down.", "慢下来，慢下来。"]],
    steaming: [["That's it! I'm chasing you!", "你等着！我来追你了！"], ["Grrr! That's my big growl!", "嗷呜！这可是我最凶的一声！"]],
    merry: [["I'm running and I'm not even moving!", "我在跑！怎么没动？"], ["Everyone's my best friend!", "你们都是我最好的朋友！"]],
    shown: [["You tricked me! Do it again!", "你骗我！再骗一次！"], ["I KNEW it! I didn't know it.", "我就知道！好吧，不知道。"]],
    back: [["Fetch!", "去捡！"], ["Your turn! Catch!", "到你了，接住！"]],
    bust: [["One more lap? No? Okay.", "再跑一圈？不行？好吧。"], ["Good race, everybody!", "大家跑得都不错！"]],
    rebuy: [["Back in! Back in! What'd I miss?", "回来了回来了！错过啥了？"], ["Second wind!", "满血复活！"]],
  },
  gremlin: {
    sit: [["Ooh, shinies.", "哟，亮闪闪的！"], ["I was under the table the whole time.", "我一直在桌子底下。"]],
    win: [["Mine now! Hee!", "归我啦！嘻！"], ["That one's going in the wall.", "这些藏墙缝里。"]],
    steal: [["Heeheehee!", "嘻嘻嘻！"], ["You folded! You folded!", "你弃了！你弃了！"]],
    lose: [["Give it BACK!", "还给我！"], ["I licked those chips. Enjoy.", "那些筹码我舔过，请慢用。"]],
    allin: [["All the shinies! ALL OF THEM!", "亮闪闪的！全都要！"], ["What does this button do?", "这个按钮是干嘛的？"]],
    hit: [["Free food!", "白送的吃的！"], ["Oh, you'll find gum in your shoe.", "等着，你鞋里会多块口香糖。"]],
    gift: [["I'm keeping this AND your wallet.", "这个归我，你钱包也归我。"], ["A present! What's wrong with it?", "礼物！说吧，哪儿坏了？"]],
    ice: [["Down my BACK! Ha!", "掉我后背里了！哈！"], ["I'm hiding this in your drink.", "我要把它藏你酒里。"]],
    steaming: [["I'm chewing the table!", "我要啃桌子了！"], ["You'll never find your car keys!", "你再也找不到车钥匙了！"]],
    merry: [["I ate a chip. A real one.", "我吃了个筹码，真的筹码。"], ["Hic! Who sewed me shut?", "嗝！谁把我缝上的？"]],
    shown: [["Cheater! Teach me!", "骗子！教教我！"], ["That's the meanest thing. I love it.", "太坏了，我喜欢。"]],
    back: [["Heads up! Oops! Not oops!", "小心！哎呀！嘿，故意的！"], ["Have two!", "送你俩！"]],
    bust: [["Back in the walls I go.", "我回墙里去了。"], ["I'm taking the light bulbs.", "灯泡我带走了。"]],
    rebuy: [["Found more under the sofa!", "沙发底下又翻出来一把！"], ["These aren't yours. Promise.", "这些不是你的，我保证。"]],
  },
  tycoon: {
    sit: [["You came a long way for this chair.", "为了坐上这把椅子，你走了很远。"], ["Everything you've won tonight was mine.", "你今晚赢的，本来都是我的。"]],
    win: [["Nothing personal. Never is.", "生意而已，从不针对谁。"], ["Put it with the rest.", "跟别的放一块儿吧。"]],
    steal: [["Sensible. Expensive, but sensible.", "明智。贵了点，但明智。"], ["You'll never know. That's what it costs.", "你永远不会知道。这就是代价。"]],
    lose: [["Good. I was getting bored.", "很好，我正嫌无聊。"], ["Broken things are worth more. Watch.", "碎过的东西更值钱。等着瞧。"]],
    allin: [["Name a number. That's the number.", "你报个数。行，就这个数。"], ["All of it. I can afford to be wrong.", "全部。我错得起。"]],
    hit: [["Send me the cleaning bill.", "清洗费记我账上。"], ["I own the tomatoes, too.", "番茄，也是我家产的。"]],
    gift: [["Generous. I'll remember.", "大方。我记住了。"], ["Nobody gives me things. They sell them.", "没人送我东西，都是卖给我。"]],
    ice: [["I bought the winter once.", "冬天我都买下来过。"], ["Pleasant.", "舒服。"]],
    steaming: [["No.", "不至于。"], ["I don't lose my temper. I lose interest.", "我从不动气，只会没了兴致。"]],
    merry: [["One glass. It's a very large glass.", "就一杯。杯子有点大。"], ["Pour for everyone.", "给大家都满上。"]],
    shown: [["Honest of you. Costly habit.", "挺坦诚。这习惯可不便宜。"], ["Thank you. That was worth the pot.", "多谢。这一眼，值一个底池。"]],
    back: [["Your change.", "找你的零钱。"], ["Keep it. I insist.", "收着吧，别客气。"]],
    bust: [["So it can be done.", "原来真有人做得到。"], ["Keep the chair. You've earned it.", "椅子归你。你配得上。"]],
    rebuy: [["That was the small case.", "刚才那只，是小箱子。"], ["Nine times broke. This makes ten.", "破产九次。加上这回，十次。"]],
  },
};

/** How many lines a Regular has for something. */
export function banterCount(character: HouseId, kind: BanterKind): number {
  return LINES[character][kind].length;
}

/** The words of a line, in the reader's language. */
export function banterText(line: Pick<Banter, "character" | "kind" | "n">, lang: Lang): string {
  const lines = LINES[line.character]?.[line.kind];
  const pick = lines?.[line.n % lines.length];
  return pick ? pick[lang === "zh" ? 1 : 0] : "";
}

// ---------- Mood ----------

/**
 * How an AI player is taking the evening, for everyone to see. Losing big
 * and being pelted wind it up ("needled", then "steaming"): it plays looser
 * and bluffs more. Drinks and flowers make it "merry": it calls too much.
 * Ice, roses and winning settle it. Each Regular has its own fuse.
 */
export type AiMood = "needled" | "steaming" | "merry";
