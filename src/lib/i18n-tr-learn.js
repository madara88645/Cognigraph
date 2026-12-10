// Turkish for the Quiz (src/modes/learn.js, src/learn/quiz.js) and the Stroop lab (src/lab/stroop.js).
// Phase 6.
//   I18N_TR_LEARN   keyed by the English text, merged into the dictionary by i18nDict()
// The Leitner ids and the stored "seen" terms stay English (they are keys, not text). The Stroop colour
// words are written here in capitals, as literals: code never upper-cases a Turkish word.
// Only plain object literals: no top-level calls.

export const I18N_TR_LEARN = {
  // ---- Quiz: the side panel
  'A quick check on what stuck.': 'Aklında ne kaldı, hızlıca bir bak.',
  'Skip to next': 'Sonrakine geç',
  'How this works': 'Bu nasıl çalışır',
  '{n} question is due.': 'Sırada {n} soru var.',
  '{n} questions are due.': 'Sırada {n} soru var.',
  'Box 1: {a} · Box 2: {b} · Box 3: {c}': '1. kutu: {a} · 2. kutu: {b} · 3. kutu: {c}',
  'Right answers come back less often: box 2 tomorrow, box 3 in four days. Wrong answers go back to box 1 and come back this session.':
    'Doğru cevaplar daha seyrek geri gelir: 2. kutu yarın, 3. kutu dört gün sonra. Yanlış cevaplar 1. kutuya döner ve bu oturumda yeniden gelir.',
  'Terms you looked up first ({n})': 'Önce baktığın terimler ({n})',
  'Terms you looked up first': 'Önce baktığın terimler',
  'Puts the glossary terms you opened at the front of the queue.': 'Sözlükte açtığın terimleri sıranın başına alır.',
  'Click a dotted term anywhere in the app and it shows up here.': 'Uygulamanın herhangi bir yerinde noktalı altı çizili bir terime tıkla, burada görünsün.',
  'Kept in this browser only, under <span class="mono">{key}</span>.': 'Yalnızca bu tarayıcıda, <span class="mono">{key}</span> altında saklanır.',
  'This browser refused to store it, so it will not survive a reload.': 'Bu tarayıcı saklamayı reddetti; sayfa yenilenince kaybolacak.',
  'Reset progress': 'İlerlemeyi sıfırla',
  'Terms you looked up come first.': 'Baktığın terimler önce geliyor.',
  'Back to the full queue.': 'Tüm sıraya dönüldü.',
  'Boxes cleared. Nothing else was stored.': 'Kutular boşaltıldı. Başka hiçbir şey saklanmamıştı.',
  'Questions are ready, one at a time.': 'Sorular hazır, birer birer gelecek.',
  'Nothing due right now.': 'Şu an sırada soru yok.',

  // ---- Quiz: the card
  'Quick self-test': 'Kendini kısaca sına',
  'Four-choice questions about the brain areas, moments and words in this app. Press <strong>Start</strong> when you are ready.':
    'Bu uygulamadaki beyin bölgeleri, anlar ve sözcükler üzerine dört seçenekli sorular. Hazır olunca <strong>Başla</strong>’ya bas.',
  'Open the quiz': 'Testi aç',
  'How the boxes work': 'Kutular nasıl çalışır',
  'Three boxes. A new item sits in box 1 and is asked straight away; get it right and it moves to box 2 (tomorrow), then box 3 (four days).':
    'Üç kutu var. Yeni bir soru 1. kutuda durur ve hemen sorulur; doğru bilirsen 2. kutuya (yarın), sonra 3. kutuya (dört gün sonra) geçer.',
  'Get it wrong and it goes back to box 1, which means it comes back this session. That is the whole system — there is no score to protect.':
    'Yanlış bilirsen 1. kutuya döner, yani bu oturumda yeniden gelir. Sistemin hepsi bu: korunacak bir puan yok.',
  'A four-choice question can only check recognition. Being able to pick the right option is not the same as understanding the mechanism.':
    'Dört seçenekli bir soru yalnızca tanıyıp tanımadığını yoklayabilir. Doğru seçeneği bulabilmek, işleyişi anlamakla aynı şey değil.',
  'from this app’s data': 'bu uygulamanın verilerinden',
  'Correct.': 'Doğru.',
  'Not this time.': 'Bu sefer olmadı.',
  'It moves up a box.': 'Bir üst kutuya geçiyor.',
  'It goes back to box 1 and returns later.': '1. kutuya dönüyor ve daha sonra yeniden gelecek.',
  'or press ↵': 'ya da ↵ tuşuna bas',
  'Press 1–4, or click.': '1–4 tuşlarına bas ya da tıkla.',
  'Nothing due right now': 'Şu an sırada soru yok',
  'Every item you have seen is waiting in box 2 or box 3. The next one is due {when}.':
    'Gördüğün her soru 2. ya da 3. kutuda bekliyor. Sıradaki {when} gelecek.',
  'Nothing to do about that — go and read something instead, or reset the boxes in the panel.':
    'Bunun için yapacak bir şey yok. Bu arada başka bir şey oku ya da paneldeki kutuları sıfırla.',
  'That item could not be turned into a question.': 'Bu öğeden bir soru çıkarılamadı.',
  '{name} — answer the question to see where it lights up.': '{name}: nerede yandığını görmek için soruyu cevapla.',
  'now': 'şimdi',
  'in {n} minutes': '{n} dakika sonra',
  'in {n} hour': '{n} saat sonra',
  'in {n} hours': '{n} saat sonra',
  'in {n} day': '{n} gün sonra',
  'in {n} days': '{n} gün sonra',

  // ---- Quiz: the questions (built from the data; only the frame is here)
  'Which region does this?': 'Bunu hangi bölge yapar?',
  'What comes next?': 'Sırada ne var?',
  'What breaks if this is damaged?': 'Burası hasar görürse ne bozulur?',
  'Which term is this?': 'Bu hangi terim?',
  'this part': 'bu bölge',
  'the next part': 'sonraki bölge',
  'from the region card': 'bölge kartından',
  'from the pathway': 'yolaktan',
  'from the glossary': 'sözlükten',
  'Group: {group}': 'Grup: {group}',
  'Connects with: {list}': 'Bağlantıları: {list}',
  'What breaks if the {name} is damaged?': '{name} hasar görürse ne bozulur?',
  'In "{title}", step {n} is the {name}: {text} Which part does the next step use?':
    '“{title}” anının {n}. adımında {name} çalışıyor: {text} Sonraki adımda hangi bölge devreye giriyor?',
  '{title} — step {n}': '{title}: {n}. adım',
  '{name} · about {ms} ms in': '{name} · yaklaşık {ms} ms sonra',

  // ---- Stroop lab: the colour words (the stimulus) and the screens
  'RED': 'KIRMIZI',
  'GREEN': 'YEŞİL',
  'BLUE': 'MAVİ',
  'YELLOW': 'SARI',
  'Stroop task': 'Stroop görevi',
  'Your own timing, one session': 'Senin süren, tek oturum',
  'A colour word appears. Press the key for the <strong>ink colour</strong>, not the word.':
    'Ekrana bir renk adı gelir. Sözcüğün kendisine değil, <strong>yazının rengine</strong> ait tuşa bas.',
  '{practice} practice trials, then {trials} scored ones. You have {s} s per trial; no answer counts as an error.':
    'Önce {practice} alıştırma denemesi, sonra puanlanan {trials} deneme. Her deneme için {s} saniyen var; cevap vermezsen hata sayılır.',
  'The colour words are in Turkish here: the effect is strongest in the language you read without effort. The keys stay D F J K.':
    'Renk adları burada Türkçe, çünkü bu etki en güçlü, zahmetsizce okuduğun dilde görülür. Tuşlar yine D F J K.',
  'This measures you on this keyboard right now, not your brain. It is a demonstration, not a test of anything clinical.':
    'Bu, beynini değil, şu an bu klavyedeki seni ölçer. Bir gösteri; tıbbi hiçbir şeyin testi değil.',
  'Escape closes.': 'Esc ile kapanır.',
  'practice {i}/{n}': 'alıştırma {i}/{n}',
  'too slow': 'çok yavaş',
  'correct': 'doğru',
  'wrong colour': 'yanlış renk',
  'Your Stroop result': 'Stroop sonucun',
  'One session, one device': 'Tek oturum, tek cihaz',
  'Too many errors to read': 'Sonucu okumak için çok fazla hata var',
  'Congruent': 'Uyumlu',
  'Incongruent': 'Uyumsuz',
  'Interference': 'Girişim',
  'Accuracy': 'Doğruluk',
  '{p}% of {n}': '%{p} ({n} denemede)',
  'Interference is the extra time the mismatched word costs you. Pathways now shows it beside the group-average steps in Shifting Attention and Making a Decision.':
    'Girişim, rengiyle uyuşmayan sözcüğün sana kaybettirdiği ek süre. Yolaklar bunu artık “Dikkati ani bir olaya çevirmek” ve “Karar vermek” anlarında, grup ortalamasına dayanan adımların yanında gösteriyor.',
  'One session on one keyboard, so treat it as your number today, not a measurement of your brain. It is not diagnostic.':
    'Tek klavyede tek bir oturum. Bunu beyninin ölçümü değil, bugünkü sayın olarak gör. Tanı koymaz.',
  'Run again': 'Yeniden dene',
  'Done': 'Tamam',
  'Stroop result saved on this device.': 'Stroop sonucun bu cihaza kaydedildi.',
};
