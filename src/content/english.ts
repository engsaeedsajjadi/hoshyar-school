/** English A1 bank written for this product. It is not copied from Prospect 1. */
import { desc, fill, mc, rng, sb, short, tf, tr, type SeedQuestion } from "./dsl";

type Word = [en: string, fa: string, ...alsoFa: string[]];
export const EN_WORDS: Record<string, Word[]> = {
  "e1-1": [["name", "نام", "اسم"], ["teacher", "معلم", "آموزگار"], ["student", "دانش‌آموز"], ["friend", "دوست"], ["morning", "صبح"], ["thanks", "ممنون", "متشکرم", "مرسی"], ["fine", "خوب"], ["goodbye", "خداحافظ"]],
  "e2-1": [["book", "کتاب"], ["pen", "خودکار"], ["pencil", "مداد"], ["desk", "میز"], ["bag", "کیف"], ["board", "تخته"], ["window", "پنجره"], ["classmate", "هم‌کلاسی"]],
  "e3-1": [["seven", "هفت"], ["eleven", "یازده"], ["twelve", "دوازده"], ["thirteen", "سیزده"], ["fifteen", "پانزده"], ["twenty", "بیست"], ["forty", "چهل"], ["old", "پیر", "قدیمی"]],
  "e3-2": [["birthday", "تولد", "روز تولد"], ["month", "ماه"], ["year", "سال"], ["today", "امروز"], ["spring", "بهار"], ["summer", "تابستان"], ["autumn", "پاییز"], ["winter", "زمستان"]],
  "e4-1": [["father", "پدر"], ["mother", "مادر"], ["brother", "برادر"], ["sister", "خواهر"], ["grandfather", "پدربزرگ"], ["grandmother", "مادربزرگ"], ["uncle", "عمو", "دایی"], ["aunt", "خاله", "عمه"]],
  "e4-2": [["doctor", "پزشک", "دکتر"], ["nurse", "پرستار"], ["engineer", "مهندس"], ["farmer", "کشاورز"], ["driver", "راننده"], ["baker", "نانوا"], ["mechanic", "مکانیک"], ["dentist", "دندان‌پزشک"]],
  "e5-1": [["shirt", "پیراهن"], ["shoes", "کفش"], ["trousers", "شلوار"], ["glasses", "عینک"], ["blue", "آبی"], ["green", "سبز"], ["white", "سفید"], ["black", "سیاه", "مشکی"]],
  "e6-1": [["kitchen", "آشپزخانه"], ["bedroom", "اتاق خواب"], ["bathroom", "حمام"], ["garage", "گاراژ", "پارکینگ"], ["chair", "صندلی"], ["table", "میز"], ["fridge", "یخچال"], ["yard", "حیاط"]],
  "e7-1": [["street", "خیابان"], ["address", "نشانی", "آدرس"], ["school", "مدرسه"], ["library", "کتابخانه"], ["park", "پارک"], ["hospital", "بیمارستان"], ["bakery", "نانوایی"], ["bookstore", "کتاب‌فروشی"]],
  "e8-1": [["bread", "نان"], ["rice", "برنج"], ["chicken", "مرغ"], ["fish", "ماهی"], ["milk", "شیر"], ["water", "آب"], ["apple", "سیب"], ["egg", "تخم‌مرغ"], ["cheese", "پنیر"]],
};

function wordQuestions(topic: string, words: Word[]): SeedQuestion[] {
  const r = rng("en-" + topic);
  const order = r.shuffle(words);
  const others = (w: Word, k: 0 | 1) => r.shuffle(words.filter((x) => x !== w)).slice(0, 3).map((x) => x[k]);
  return [
    ...order.slice(0, 2).map((w) => mc(topic, 1, `معنی «${w[0]}» چیست؟`, [w[1], ...others(w, 1)], "واژه را در یک جمله تصور کن.", `${w[0]} یعنی «${w[1]}».`)),
    ...order.slice(2, 4).map((w) => mc(topic, 1, `کدام واژه یعنی «${w[1]}»؟`, [w[0], ...others(w, 0)], "حرف اول هر واژه را بلند بخوان.", `«${w[1]}» به انگلیسی ${w[0]} است.`)),
    ...order.slice(4, 6).map((w) => short(topic, 2, "en", `واژه انگلیسی «${w[1]}» را بنویس.`, [w[0]], `با حرف ${w[0][0]} شروع می‌شود و ${w[0].length} حرف دارد.`, `${w[0]}`)),
    ...order.slice(6, 8).map((w) => short(topic, 2, "en", "به صدا گوش کن و واژه را بنویس (دیکته).", [w[0]], `معنی واژه: ${w[1]}`, `واژه ${w[0]} بود، یعنی «${w[1]}».`, w[0])),
  ];
}

const HAND: SeedQuestion[] = [
  // e0-1
  mc("e0-1", 1, "حرف کوچک G کدام است؟", ["g", "q", "j", "p"], "در نوشتن، دُم آن به چپ برمی‌گردد.", "G و g یک حرف‌اند."),
  mc("e0-1", 1, "حرف بزرگ r کدام است؟", ["R", "P", "B", "K"], "در واژه Reza حرف اول است.", "r و R یک حرف‌اند."),
  short("e0-1", 1, "en", "بعد از حرف M در الفبا چه حرفی می‌آید؟", ["N"], "الفبا را از K بخوان.", "K، L، M، N"),
  short("e0-1", 1, "en", "قبل از حرف S در الفبا چه حرفی است؟", ["R"], "الفبا را از P بخوان.", "P، Q، R، S"),
  mc("e0-1", 2, "کدام نام درست نوشته شده است؟", ["Sara", "sara", "sARA", "SarA"], "نام افراد با چه حرفی شروع می‌شود؟", "حرف اول نام با حرف بزرگ و بقیه با حرف کوچک نوشته می‌شود."),
  tf("e0-1", 1, "الفبای انگلیسی 26 حرف دارد.", true, "از A تا Z بشمار.", "از A تا Z بیست‌وشش حرف است."),
  tf("e0-1", 2, "جمله انگلیسی با حرف بزرگ شروع می‌شود.", true, "به اول جمله‌های یک متن نگاه کن.", "حرف اول جمله همیشه بزرگ است."),
  short("e0-1", 2, "en", "به صدا گوش کن و حرف‌ها را بنویس.", ["B D P", "BDP"], "سه حرف می‌شنوی.", "حرف‌ها B و D و P بودند.", "B. D. P."),
  // e0-2
  mc("e0-2", 1, "کدام حرف صدادار است؟", ["e", "b", "t", "m"], "پنج حرف صدادار اصلی داریم.", "a، e، i، o، u حرف‌های صدادارند."),
  mc("e0-2", 1, "صدای اول واژه «ship» مثل کدام حرف فارسی است؟", ["ش", "س", "ه", "چ"], "s و h کنار هم یک صدا می‌سازند.", "sh صدای «ش» می‌دهد."),
  mc("e0-2", 1, "صدای اول واژه «chair» مثل کدام حرف فارسی است؟", ["چ", "ک", "ش", "ج"], "c و h کنار هم یک صدا می‌سازند.", "ch صدای «چ» می‌دهد."),
  mc("e0-2", 2, "کدام واژه با بقیه هم‌قافیه نیست؟", ["dog", "cat", "hat", "bat"], "صدای آخر را گوش کن.", "cat، hat و bat با at تمام می‌شوند."),
  short("e0-2", 1, "en", "به صدا گوش کن و واژه سه‌حرفی را بنویس.", ["cat"], "یک حیوان خانگی است.", "cat یعنی گربه.", "cat"),
  short("e0-2", 2, "en", "به صدا گوش کن و واژه سه‌حرفی را بنویس.", ["pen"], "با آن می‌نویسیم.", "pen یعنی خودکار.", "pen"),
  fill("e0-2", 2, "en", "حرف جاافتاده را بنویس: b _ g (کیف)", ["a"], "صدای کوتاه «اَ» است.", "bag"),
  tf("e0-2", 2, "حرف k در واژه «know» خوانده می‌شود.", false, "واژه را بلند بخوان.", "k در اول know خاموش است."),
  // e1-1
  mc("e1-1", 1, "در پاسخ «What's your name?» کدام درست است؟", ["My name is Ali.", "I am fine.", "Good morning.", "Your name is Ali."], "نام خودت را می‌گویی.", "با My name is خودمان را معرفی می‌کنیم."),
  mc("e1-1", 1, "در پاسخ «How are you?» کدام مناسب است؟", ["I'm fine, thanks.", "I'm Sara.", "Goodbye.", "My name is Sara."], "حال تو را پرسیده است.", "I'm fine یعنی خوبم."),
  sb("e1-1", 2, "en", "My name is Parham.", "اول «نام من» را بساز.", ["Parham is my name."]),
  tr("e1-1", 2, "en", "به انگلیسی بنویس: «نام خانوادگی من احمدی است.»", ["My last name is Ahmadi.", "My surname is Ahmadi.", "My family name is Ahmadi."], "نام خانوادگی می‌شود last name."),
  tf("e1-1", 2, "«Good morning» را شب هنگام خداحافظی می‌گوییم.", false, "morning یعنی چه؟", "Good morning سلام صبحگاهی است."),
  // e1-2
  fill("e1-2", 1, "en", "I ___ a student.", ["am", "'m"], "با I کدام شکل فعل بودن می‌آید؟", "با I همیشه am می‌آید."),
  fill("e1-2", 1, "en", "She ___ my teacher.", ["is", "'s"], "با he و she و it کدام می‌آید؟", "با she از is استفاده می‌کنیم."),
  fill("e1-2", 1, "en", "You ___ my friend.", ["are", "'re"], "با you کدام می‌آید؟", "با you از are استفاده می‌کنیم."),
  mc("e1-2", 1, "«نام تو» به انگلیسی کدام است؟", ["your name", "my name", "his name", "you name"], "صفت ملکی دوم شخص را پیدا کن.", "your یعنی «ـِ تو»."),
  sb("e1-2", 2, "en", "I am a student.", "اول فاعل، بعد فعل."),
  sb("e1-2", 2, "en", "Are you a teacher?", "در پرسش، فعل بودن اول می‌آید."),
  mc("e1-2", 2, "شکل منفی «I am a teacher.» کدام است؟", ["I am not a teacher.", "I not am a teacher.", "I don't am a teacher.", "No I am a teacher."], "not بعد از فعل بودن می‌آید.", "am + not"),
  tr("e1-2", 3, "en", "به انگلیسی بنویس: «آیا تو دانش‌آموز هستی؟»", ["Are you a student?"], "با Are شروع کن."),
  // e2-1
  sb("e2-1", 2, "en", "This is my friend.", "با This شروع کن."),
  mc("e2-1", 1, "برای معرفی دوستت به معلم کدام مناسب است؟", ["This is my friend, Amir.", "What's your name?", "I am Amir's.", "My name is friend."], "This is …", "This is … برای معرفی کسی است."),
  fill("e2-1", 2, "en", "It is ___ book. (یک)", ["a"], "book با صدای بی‌صدا شروع می‌شود.", "قبل از صدای بی‌صدا a می‌آید."),
  tr("e2-1", 2, "fa", "به فارسی بنویس: «He is my classmate.»", ["او هم‌کلاسی من است", "او همکلاسی من است", "او هم کلاسی منه", "او هم‌کلاسی‌ام است"], "classmate = class + mate"),
  // e2-2
  fill("e2-2", 1, "en", "Mina is my sister. ___ is ten.", ["She"], "Mina دختر است.", "برای زن و دختر she می‌آید."),
  fill("e2-2", 1, "en", "Reza is my friend. ___ is in class 7.", ["He"], "Reza پسر است.", "برای مرد و پسر he می‌آید."),
  mc("e2-2", 1, "«نام او (دختر)» کدام است؟", ["her name", "his name", "she name", "he name"], "صفت ملکی مؤنث را پیدا کن.", "her برای زن و دختر است."),
  mc("e2-2", 2, "What's ___ name? — His name is Omid.", ["his", "her", "he", "she"], "پاسخ را ببین.", "در پاسخ His آمده، پس درباره یک مرد پرسیده‌اند."),
  sb("e2-2", 2, "en", "Her name is Zahra.", "اول «نام او» را بساز."),
  sb("e2-2", 2, "en", "What is his name?", "با What شروع کن."),
  tr("e2-2", 2, "en", "به انگلیسی بنویس: «نام او (پسر) علی است.»", ["His name is Ali."], "برای پسر his می‌آید."),
  tf("e2-2", 2, "در جمله «Her name is Ali.» اگر علی پسر باشد، Her درست است.", false, "her برای چه کسی است؟", "باید His name is Ali گفت."),
  // e3-1
  mc("e3-1", 1, "در پاسخ «How old are you?» کدام درست است؟", ["I'm thirteen.", "I'm fine.", "It's a book.", "My name is Nima."], "سن را پرسیده است.", "سن را با I'm + عدد می‌گوییم."),
  sb("e3-1", 2, "en", "How old are you?", "با How شروع کن."),
  short("e3-1", 2, "en", "عدد 30 را به حروف انگلیسی بنویس.", ["thirty"], "شبیه thirteen است ولی آخرش ty دارد.", "thirty = 30 و thirteen = 13"),
  tr("e3-1", 2, "en", "به انگلیسی بنویس: «من سیزده سال دارم.»", ["I am thirteen years old.", "I am 13 years old.", "I am thirteen.", "I am 13."], "در انگلیسی برای سن از فعل بودن استفاده می‌کنیم، نه have."),
  // e3-2
  sb("e3-2", 2, "en", "When is your birthday?", "با When شروع کن."),
  mc("e3-2", 1, "«When's your birthday?» یعنی چه؟", ["تولدت کی است؟", "چند سال داری؟", "اسمت چیست؟", "کجا هستی؟"], "When زمان را می‌پرسد.", "When یعنی «کی، چه زمانی»."),
  fill("e3-2", 2, "en", "My birthday is ___ Mehr. (در)", ["in"], "برای ماه‌ها چه حرف اضافه‌ای می‌آید؟", "قبل از نام ماه in می‌آید."),
  tr("e3-2", 2, "en", "به انگلیسی بنویس: «تولد من در آبان است.»", ["My birthday is in Aban."], "قبل از ماه in بیاور."),
  // e4-1
  mc("e4-1", 1, "برادرِ پدر تو چه نسبتی با تو دارد؟", ["uncle", "aunt", "brother", "grandfather"], "به فارسی «عمو» است.", "uncle هم عمو و هم دایی است."),
  mc("e4-1", 2, "Who's this? —", ["She's my mother.", "I'm fine.", "It's in Mehr.", "I'm twelve."], "Who درباره شخص می‌پرسد.", "پاسخ باید یک شخص باشد."),
  sb("e4-1", 2, "en", "This is my family.", "با This شروع کن."),
  mc("e4-1", 2, "نام مادر سارا چیست؟", ["Maryam", "Sara", "Ali", "Mina"], "دنبال واژه mother بگرد.", "در متن آمده: My mother is Maryam.", { passage: "Hello! I am Sara. My father is Ali and my mother is Maryam. I have one sister. Her name is Mina. She is five years old." }),
  mc("e4-1", 3, "خواهر سارا چند ساله است؟", ["5", "1", "7", "12"], "ضمیر She به چه کسی برمی‌گردد؟", "She به Mina برمی‌گردد: five years old.", { passage: "Hello! I am Sara. My father is Ali and my mother is Maryam. I have one sister. Her name is Mina. She is five years old." }),
  // e4-2
  fill("e4-2", 1, "en", "He is ___ engineer. (یک)", ["an"], "engineer با حرف صدادار شروع می‌شود.", "قبل از صدای صدادار an می‌آید."),
  fill("e4-2", 1, "en", "She is ___ doctor. (یک)", ["a"], "doctor با صدای بی‌صدا شروع می‌شود.", "قبل از صدای بی‌صدا a می‌آید."),
  sb("e4-2", 2, "en", "What is your father's job?", "با What شروع کن."),
  tr("e4-2", 2, "en", "به انگلیسی بنویس: «مادرم پرستار است.»", ["My mother is a nurse."], "قبل از شغل a یا an لازم است."),
  mc("e4-2", 2, "چه کسی به بیماران کمک می‌کند؟", ["nurse", "baker", "farmer", "driver"], "در بیمارستان کار می‌کند.", "nurse یعنی پرستار."),
  // e5-1
  mc("e5-1", 2, "«a blue shirt» یعنی چه؟", ["یک پیراهن آبی", "یک کفش آبی", "یک پیراهن سبز", "یک شلوار آبی"], "رنگ در انگلیسی قبل از اسم می‌آید.", "blue آبی و shirt پیراهن است."),
  sb("e5-1", 2, "en", "My shoes are black.", "رنگ آخر جمله می‌آید."),
  tr("e5-1", 2, "en", "به انگلیسی بنویس: «یک کیف قرمز»", ["a red bag"], "اول رنگ، بعد اسم."),
  tf("e5-1", 2, "ترتیب «a shirt white» درست است.", false, "جای صفت در انگلیسی کجاست؟", "صفت قبل از اسم می‌آید: a white shirt."),
  // e5-2
  fill("e5-2", 1, "en", "He is ___ a coat. (wear)", ["wearing"], "به فعل ing اضافه کن.", "is + wearing"),
  mc("e5-2", 1, "«What's she wearing?» درباره چه می‌پرسد؟", ["لباس او", "سن او", "شغل او", "نشانی او"], "wear یعنی پوشیدن.", "می‌پرسد او چه پوشیده است."),
  sb("e5-2", 2, "en", "She is wearing a white dress.", "فاعل، is، فعل ing‌دار، بعد لباس."),
  sb("e5-2", 2, "en", "What is he wearing?", "با What شروع کن."),
  tr("e5-2", 2, "en", "به انگلیسی بنویس: «او (پسر) یک پیراهن سبز پوشیده است.»", ["He is wearing a green shirt."], "is wearing"),
  fill("e5-2", 2, "en", "They ___ wearing uniforms.", ["are", "'re"], "با they کدام شکل فعل بودن می‌آید؟", "they are"),
  mc("e5-2", 2, "کفش‌های علی چه رنگ است؟", ["black", "blue", "white", "brown"], "دنبال shoes بگرد.", "در متن آمده: His shoes are black.", { passage: "Look at Ali. He is tall. He is wearing a blue shirt and brown trousers. His shoes are black." }),
  mc("e5-2", 3, "کدام جمله درست است؟", ["I am wearing glasses.", "I wearing glasses.", "I is wearing glasses.", "I am wear glasses."], "am + فعل ing‌دار", "هم am لازم است و هم ing."),
  // e6-1
  mc("e6-1", 1, "کجا غذا می‌پزیم؟", ["in the kitchen", "in the bedroom", "in the garage", "in the bathroom"], "یخچال هم آنجاست.", "kitchen یعنی آشپزخانه."),
  sb("e6-1", 2, "en", "There is a table in the kitchen.", "با There شروع کن."),
  tr("e6-1", 2, "fa", "به فارسی بنویس: «My bedroom is small.»", ["اتاق خواب من کوچک است", "اتاق خوابم کوچک است"], "small یعنی کوچک."),
  tf("e6-1", 1, "ماشین را در garage می‌گذاریم.", true, "garage را در فارسی هم می‌گوییم.", "garage یعنی گاراژ."),
  // e6-2
  mc("e6-2", 1, "در پاسخ «Where is your father?» کدام مناسب است؟", ["He's in the living room.", "He's a doctor.", "He's forty.", "He's Ali."], "Where جا را می‌پرسد.", "Where یعنی کجا."),
  fill("e6-2", 2, "en", "My mother is ___ in the kitchen. (cook)", ["cooking"], "کاری که همین حالا انجام می‌شود.", "is + cooking"),
  sb("e6-2", 2, "en", "What are you doing?", "با What شروع کن."),
  sb("e6-2", 2, "en", "The book is on the desk.", "on یعنی روی."),
  tr("e6-2", 2, "en", "به انگلیسی بنویس: «من دارم کتاب می‌خوانم.»", ["I am reading a book.", "I am reading."], "am + reading"),
  mc("e6-2", 1, "«The cat is under the table.» گربه کجاست؟", ["زیر میز", "روی میز", "کنار میز", "داخل میز"], "under برعکس on است.", "under یعنی زیر."),
  mc("e6-2", 2, "پدربزرگ چه می‌کند؟", ["watching TV", "cooking", "sleeping", "playing"], "نام grandfather را پیدا کن.", "در متن آمده: My grandfather is watching TV.", { passage: "It is Friday. We are at home. My mother is cooking in the kitchen. My grandfather is watching TV in the living room. I am doing my homework." }),
  desc("e6-2", 3, "سه جمله انگلیسی بنویس که بگوید اعضای خانواده تو همین حالا کجا هستند و چه می‌کنند.", "My father is in the living room. He is reading. My sister is playing in the yard.", [["سه جمله نوشته و معنا دارد", 2], ["جای افراد را گفته است", 1], ["شکل am/is/are + ing درست است", 2]], "از Where و doing کمک بگیر."),
  // e7-1
  mc("e7-1", 1, "کجا کتاب امانت می‌گیریم؟", ["library", "bakery", "hospital", "park"], "ساکت است و پر از کتاب.", "library یعنی کتابخانه."),
  sb("e7-1", 2, "en", "What is your address?", "با What شروع کن."),
  fill("e7-1", 2, "en", "My house is ___ Hafez Street. (در)", ["on", "in"], "قبل از نام خیابان on یا in می‌آید.", "on Hafez Street یا in Hafez Street"),
  tr("e7-1", 2, "en", "به انگلیسی بنویس: «مدرسه من کجاست؟»", ["Where is my school?"], "با Where شروع کن."),
  // e7-2
  mc("e7-2", 1, "شماره «double five» یعنی چه؟", ["55", "5", "25", "52"], "double یعنی دو بار.", "double five = 55"),
  mc("e7-2", 1, "برای پرسیدن شماره تلفن کدام درست است؟", ["What's your phone number?", "Where's your phone number?", "How old is your phone?", "Who's your phone number?"], "شماره یک «چیز» است.", "با What می‌پرسیم."),
  short("e7-2", 2, "en", "به صدا گوش کن و شماره را با رقم بنویس.", ["2 7 5 1", "2751"], "چهار رقم می‌شنوی.", "two seven five one = 2751", "two, seven, five, one"),
  fill("e7-2", 1, "en", "___ is the bakery? — It's on Azadi Street.", ["Where"], "پاسخ یک جا است.", "برای جا Where می‌پرسیم."),
  fill("e7-2", 1, "en", "___ is this? — It's my book.", ["What"], "پاسخ یک چیز است.", "برای چیز What می‌پرسیم."),
  sb("e7-2", 2, "en", "Where is the library?", "با Where شروع کن."),
  mc("e7-2", 2, "کدام پرسش درباره شخص است؟", ["Who is he?", "Where is he?", "What is it?", "When is it?"], "پاسخش نام یک نفر است.", "Who یعنی چه کسی."),
  tr("e7-2", 2, "en", "به انگلیسی بنویس: «شماره تلفن تو چیست؟»", ["What is your phone number?", "What is your telephone number?"], "با What شروع کن."),
  // e8-1
  mc("e8-1", 1, "کدام نوشیدنی است؟", ["milk", "bread", "rice", "egg"], "آن را در لیوان می‌ریزیم.", "milk یعنی شیر."),
  mc("e8-1", 2, "کدام میوه است؟", ["apple", "fish", "cheese", "chicken"], "روی درخت است.", "apple یعنی سیب."),
  sb("e8-1", 2, "en", "I have bread and cheese.", "فاعل، فعل، بعد خوراکی‌ها.", ["I have cheese and bread."]),
  tr("e8-1", 2, "fa", "به فارسی بنویس: «Water is good for you.»", ["آب برای تو خوب است", "آب برای شما خوب است", "آب برات خوبه"], "for you یعنی برای تو."),
  // e8-2
  mc("e8-2", 1, "در پاسخ «What's your favorite food?» کدام مناسب است؟", ["It's fish and rice.", "It's on the table.", "I'm hungry at school.", "It's in Mehr."], "نام یک غذا را می‌خواهد.", "favorite food یعنی غذای مورد علاقه."),
  sb("e8-2", 2, "en", "My favorite drink is milk.", "اول «نوشیدنی مورد علاقه من» را بساز.", ["Milk is my favorite drink."]),
  sb("e8-2", 2, "en", "What is your favorite food?", "با What شروع کن."),
  tr("e8-2", 2, "en", "به انگلیسی بنویس: «غذای مورد علاقه من کباب است.»", ["My favorite food is kebab.", "My favourite food is kebab.", "Kebab is my favorite food."], "my favorite food"),
  tr("e8-2", 2, "fa", "به فارسی بنویس: «I like apples.»", ["من سیب دوست دارم", "سیب دوست دارم", "من سیب‌ها را دوست دارم"], "like یعنی دوست داشتن."),
  tf("e8-2", 2, "favorite یعنی «مورد علاقه».", true, "در جمله My favorite color is blue ببین.", "favorite چیزی است که بیشتر از بقیه دوست داری."),
  fill("e8-2", 2, "en", "Her favorite ___ is orange juice. (نوشیدنی)", ["drink"], "آبمیوه را می‌خوریم یا می‌نوشیم؟", "drink یعنی نوشیدنی."),
  desc("e8-2", 3, "در سه جمله انگلیسی خودت، سن خودت و غذای مورد علاقه‌ات را معرفی کن.", "My name is Nima. I am thirteen years old. My favorite food is pizza.", [["خود را معرفی کرده است", 1], ["سن را درست گفته است", 1], ["غذای مورد علاقه را گفته است", 1], ["دستور زبان و حرف بزرگ درست است", 2]], "از جمله‌هایی که در درس‌ها یاد گرفتی کمک بگیر."),
];

export function englishQuestions(): SeedQuestion[] {
  return [...Object.entries(EN_WORDS).flatMap(([t, w]) => wordQuestions(t, w)), ...HAND];
}
