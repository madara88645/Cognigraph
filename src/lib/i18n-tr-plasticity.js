// Turkish for Plasticity mode: the story card, the start and end cards, the close-up, the "Details for
// the curious" panel and the How-it-works tab (src/modes/plasticity.js), the Diagram view
// (plasticity-diagram.js), the close-up labels (plasticity-3d.js), the words the validator and the
// mechanisms put on screen (src/llm/plasticity-llm.js), and the built-in stories
// (src/data/plasticity-examples.js). Phase 6.
//   I18N_TR_PLASTICITY   keyed by the English text, merged into the dictionary by i18nDict()
//   I18N_TRD_ARCHETYPES  the built-in stories by id, laid over PLX_ARCHETYPES at boot (i18n-data.js)
// The plain level of a story (hook, label, plain, role, takeaway, sure_plain) uses everyday words only:
// "hafıza merkezi", "iyi sürpriz", "hata sinyali"; the science words live in the detail level.
// Only plain object literals: no top-level calls.

export const I18N_TR_PLASTICITY = {
  // Reader-paced prediction experiment
  'Try it with music': 'Müzikte dene',
  'Did your music taste change?': 'Müzik zevkin değişti mi?',
  'Imagine finishing four songs of the same genre. Now skip one and finish the next three, or skip all four.': 'Aynı türden dört şarkıyı sonuna kadar dinlediğini düşün. Şimdi birini atlayıp sonraki üçünü bitir ya da dördünü de atla.',
  'Listening pattern': 'Dinleme örüntüsü',
  'Skip one': 'Birini atla',
  'Skip four': 'Dördünü atla',
  'Chance of finishing the next song': 'Sıradaki şarkıyı bitirme olasılığı',
  'After the first skip, the estimate fell from {a} to {b}.': 'Beşinci şarkıyı atlayınca tahmin düştü ({a} → {b}).',
  'A fast learner can overreact to a single skip. You might just have taken a call.': 'Hızlı öğrenen model tek bir istisnaya fazla tepki verebilir. Belki de sadece telefonun çaldı.',
  'If the change lasts, a faster learner picks up the new pattern sooner.': 'Tercihin kalıcı olarak değiştiyse hızlı öğrenen model bunu daha erken fark eder.',
  'Back to my results': 'Sonuçlarıma dön',
  'These are invented listening histories. The model only sees finishes and skips.': 'Bu örnek hayalî. Model sadece hangi şarkıların bitirildiğini ya da atlandığını biliyor.',
  'The same neuron starts over. One genre is the cue. Finishing a song counts as 1 and skipping counts as 0. It updates the weight after each track, exactly as it did for the bell.': 'Aynı yapay sinir hücresi sıfırdan başlıyor. Girdi, aynı türden bir şarkı. Şarkıyı bitirirsen sonuç 1, atlarsan 0. Her şarkıdan sonra ağırlık zil örneğindeki gibi güncelleniyor.',
  'Model’s estimate of food arriving': 'Modelin yemek beklentisi',
  'Model estimate after each round, starting at 50%': 'Modelin %50’den başlayan ve her turun sonunda güncellenen tahmini',
  'One meal raised the model’s estimate. Your first guess could also draw on past experience.': 'Yemek gelince modelin beklentisi yükseldi. Sen ilk tahmininde geçmiş deneyimlerinden de yararlanmış olabilirsin.',
  'You may already expect food when you hear the bell. The artificial neuron expresses its expectation as a number.': 'Zili duyunca artık yemek bekliyor olabilirsin. Yapay sinir bu beklentiyi bir sayıyla ifade ediyor.',
  'All eight predictions': 'Sekiz tahmini de gör',
  'Small updates let earlier experience linger. The model takes longer to change its prediction.': 'Küçük adımlarla öğrenirken önceki deneyimin etkisi daha uzun sürer. Modelin fikrini değiştirmesi zaman alır.',
  'Large updates pick up a change quickly. A single exception can also mislead the model.': 'Büyük adımlar değişimi hızla yakalar. Tek bir istisna da modeli kolayca yanıltabilir.',
  'Try another learning rate. The same eight meals and omissions can produce different expectations.': 'Hızı değiştir. Aynı sekiz sonuç, farklı öğrenme hızlarında farklı beklentiler yaratabilir.',
  'The same meal changes the estimate less each time. The prediction is already close.': 'Her yemekte beklenti biraz daha az değişiyor. Modelin tahmini zaten sonuca yakın.',
  'The pattern changed. The model expected food, so missing it caused a large correction.': 'Düzen değişti. Model yemek bekliyordu. Yemek gelmeyince tahminini büyük ölçüde değiştirdi.',
  'Now the model expects no food. When did you change your mind?': 'Model artık yemek beklemiyor. Sen ne zaman fikrini değiştirdin?',
  'Each new outcome still matters, but the prediction error is shrinking again.': 'Model her sonuçtan öğrenmeye devam ediyor. Tahmin hatası yeniden küçülüyor.',
  'How did it learn?': 'Nasıl öğrendi?',
  'One artificial neuron hears the same bell each time. Its input is always 1. It starts with weight 0 and a 50% estimate.': 'Tek bir yapay sinir hücresine her turda aynı zil sinyalini veriyoruz. Girdi hep 1. Başlangıçta ağırlık 0, yemek olasılığı %50.',
  'Food counts as 1 and no food as 0. The model subtracts its estimate from that outcome, then adds the error times the learning rate to its weight.': 'Yemek gelirse sonuç 1, gelmezse 0. Model sonuçtan tahminini çıkarır. Bu hatayı öğrenme hızıyla çarpıp ağırlığına ekler.',
  'Last update with learning rate {rate} and error {error}. The weight went from {old} to {next}.': 'Son adımda öğrenme hızı {rate}, hata {error} oldu. Ağırlık {old} değerinden {next} değerine geçti.',
  'In people, attention, memory and prior experience also shape expectations. The picture shows example brain areas. Only the artificial neuron uses this equation.': 'İnsanda dikkat, bellek ve geçmiş deneyimler de beklentiyi biçimlendirir. Görselde bu sürece katılabilen bazı bölgeler var. Bu eşitlik yalnızca yapay sinirin hesabını gösteriyor.',
  'The model runs on this device. Your guesses stay in this exercise.': 'Model bu cihazda çalışır. Tahminlerin yalnızca bu alıştırmada kullanılır.',
  'Slow': 'Yavaş',
  'Medium': 'Orta',
  'Fast': 'Hızlı',
  'What changed after round four?': 'Dördüncü turdan sonra ne değişti?',
  'You predicted no food in {count} of the last four rounds. At this speed the model first favoured no food in round {n}.': 'Son dört turun {count} tanesinde “gelmez” dedin. Bu hızda model ilk kez {n}. turda yemek gelmemesini daha olası buldu.',
  'Round': 'Tur',
  'Your guess': 'Tahminin',
  'Food': 'Yemek',
  '+ means food, − means no food. Each percentage is the model’s estimate before the result.': '+ yemek var, − yemek yok. Yüzdeler modelin sonucu görmeden önceki tahmini.',
  'Learning rate': 'Öğrenme hızı',
  'See the bell story in the brain': 'Zil örneğini beyinde izle',
  'Try again': 'Tekrar dene',
  'You and AI': 'Sen ve yapay zekâ',
  'A bell rings. Will food follow?': 'Zil çaldı. Ardından yemek gelir mi?',
  'Make your next prediction. The model learns from the outcomes, independently of your choices.': 'Sıradaki tahminini yap. Model, seçimlerinden bağımsız olarak sonuçlardan öğreniyor.',
  'Imagine hearing the same bell eight times. Make a prediction each time and see how a single artificial neuron learns alongside you.': 'Aynı zili sekiz kez duyduğunu düşün. Her turda tahminini yap ve tek bir yapay sinir hücresinin seninle birlikte nasıl öğrendiğini izle.',
  'Food will come': 'Gelir',
  'No food': 'Gelmez',
  'Food arrived.': 'Yemek geldi.',
  'No food this time.': 'Bu kez yemek gelmedi.',
  'You expected food.': 'Yemek bekliyordun.',
  'You expected no food.': 'Yemek beklemiyordun.',
  'Next bell': 'Sonraki zil',
  'Compare your predictions': 'Tahminleri karşılaştır',
  'Brain areas are illustrative. The numbers describe only the artificial neuron.': 'Beyin görseli temsilî. Sayılar yalnızca yapay sinir hücresine ait.',
  'Compare your predictions in eight rounds': 'Sekiz turda tahminlerini modelle karşılaştır',

  // ---- the start card
  'When you practise something, some connections in your brain get stronger and others weaker. Watch it happen.':
    'Bir şeyi çalıştıkça beynindeki bazı bağlantılar güçlenir, bazıları zayıflar. Nasıl olduğunu izle.',
  'Write your own…': 'Kendi hikâyeni yaz…',
  '(needs your own AI key)': '(kendi yapay zekâ anahtarın gerekir)',
  'What are you learning? For example: a new language, juggling, chess openings':
    'Ne öğreniyorsun? Örneğin: yeni bir dil, jonglörlük, satranç açılışları',
  'Write my story': 'Hikâyemi yaz',
  'Show the closest example': 'En yakın örneği göster',
  'An AI (<span class="mono">{model}</span>) writes the story with your own OpenRouter key, which stays in this browser. AI stories are not checked.':
    'Hikâyeyi bir yapay zekâ (<span class="mono">{model}</span>) senin OpenRouter anahtarınla yazar; anahtar bu tarayıcıda kalır. Yapay zekâ hikâyeleri denetlenmez.',
  'Writing your own story can’t run inside this preview. Open the hosted version to use a key.':
    'Kendi hikâyeni yazmak bu önizlemede çalışmaz. Anahtar kullanmak için yayındaki sürümü aç.',
  'To get a story written for your words, add your own OpenRouter key.':
    'Senin sözlerine göre bir hikâye yazılsın istiyorsan kendi OpenRouter anahtarını ekle.',
  'Add a key': 'Anahtar ekle',
  'Example: {title}': 'Örnek: {title}',

  // ---- the story card
  'Story': 'Hikâye',
  '← Stories': '← Hikâyeler',
  'How to show the story': 'Hikâye nasıl gösterilsin',
  'Brain': 'Beyin',
  'Diagram': 'Şema',
  'A plain picture of just this step': 'Yalnızca bu adımın sade bir resmi',
  'Diagram: showing only the part of the story this step is about.': 'Şema: hikâyenin yalnızca bu adımla ilgili kısmı gösteriliyor.',
  'Brain view.': 'Beyin görünümü.',
  'Your story': 'Senin hikâyen',
  'Your learning story': 'Senin öğrenme hikâyen',
  '{name} · {n} of {total}': '{name} · {n}/{total}',
  '{badge} · cut short': '{badge} · yarım kaldı',
  'Written by an AI, not checked': 'Yapay zekâ yazdı, denetlenmedi',
  'Simplified model': 'Basitleştirilmiş model',
  'Partly shown in people': 'Kısmen insanlarda gösterildi',
  'Mostly from animal studies': 'Çoğunlukla hayvan çalışmalarından',
  'human-direct': 'doğrudan insanda',
  'animal-inferred': 'hayvanlardan çıkarsandı',
  'estimated': 'tahmini',
  'Zoom into one connection': 'Tek bir bağlantıya yakınlaş',
  'Zoom in': 'Yakınlaş',
  'Writing the next part…': 'Sonraki kısım yazılıyor…',
  'Finish': 'Bitir',
  'Back': 'Geri',
  'Next': 'İleri',
  'More': 'Ayrıntılar',
  'Play the next steps by themselves': 'Sonraki adımlar kendi kendine oynasın',
  'Stop autoplay': 'Otomatik oynatmayı durdur',
  'Details for the curious': 'Meraklısına ayrıntılar',
  'In this picture each shape is one whole brain area, not one nerve cell, and each bundle of threads is one link: more threads means a stronger link in the model. Once the step’s change happens, slightly warmer threads are the ones it added and dotted threads the ones it took away.':
    'Bu resimde her şekil tek bir sinir hücresi değil, koca bir beyin bölgesi; her iplik demeti de bir bağlantı. Modelde iplik ne kadar çoksa bağlantı o kadar güçlü. Adımdaki değişiklik gerçekleşince, biraz daha sıcak renkli iplikler eklenenleri, noktalı iplikler de eksilenleri gösterir.',
  'Science words': 'Bilimsel terimler',
  'In science words': 'Bilimsel dille',
  'switched off': 'kapalı',
  'How sure': 'Ne kadar emin olabiliriz',
  '{badge}. The app only checks that the brain areas exist, and works out the strengths itself.':
    '{badge}. Uygulama yalnızca beyin bölgelerinin gerçekten var olup olmadığına bakar; güçleri kendisi hesaplar.',
  'no change': 'değişiklik yok',
  '▲ stronger': '▲ daha güçlü',
  '▼ weaker': '▼ daha zayıf',
  'same': 'aynı',
  '▲ stronger overall': '▲ sonuçta daha güçlü',
  '▼ weaker overall': '▼ sonuçta daha zayıf',
  'The {name} is switched off in Atlas, so this link can’t change.': '{name} Atlas’ta kapalı, bu yüzden bu bağlantı değişemiyor.',
  'Without the surprise signal, this weakening can’t happen either.': 'Sürpriz sinyali olmadan bu zayıflama da olamıyor.',
  'Marked, but no good surprise came, so the change fades.': 'Değişiklik işaretlendi ama iyi bir sürpriz gelmedi, bu yüzden siliniyor.',
  'Sleep replay needs the memory hub, which is switched off in Atlas.': 'Uykuda yeniden oynatma için hafıza merkezi gerekir; o da Atlas’ta kapalı.',
  'This change was blocked.': 'Bu değişiklik engellendi.',

  // ---- writing (with a key)
  'Writing your story…': 'Hikâyen yazılıyor…',
  'An AI is choosing the brain areas and what changes at each step. The app checks it, works out the strengths and draws it.':
    'Bir yapay zekâ beyin bölgelerini ve her adımda neyin değiştiğini seçiyor. Uygulama bunu denetliyor, güçleri hesaplıyor ve çiziyor.',
  '{n} connection so far.': 'Şimdiye kadar {n} bağlantı.',
  '{n} connections so far.': 'Şimdiye kadar {n} bağlantı.',
  'Stop': 'Durdur',

  // ---- the end card
  '{name} · the end': '{name} · son',
  'What to remember': 'Aklında kalsın',
  'Practice changed which connections are strong.': 'Pratik, hangi bağlantıların güçlü olduğunu değiştirdi.',
  'Each shape is one whole brain area; more threads means a stronger link. Dotted threads are the ones a connection lost over the whole story.':
    'Her şekil koca bir beyin bölgesi; iplik ne kadar çoksa bağlantı o kadar güçlü. Noktalı iplikler, bir bağlantının hikâye boyunca kaybettikleri.',
  'The small line marks where each connection started; the bar shows where it ended, over the whole story.':
    'Küçük çizgi her bağlantının nereden başladığını, çubuk da hikâyenin sonunda nereye vardığını gösteriyor.',
  'An experiment': 'Bir deney',
  'What if there’s no good surprise?': 'Ya iyi sürpriz hiç gelmezse?',
  'Bring the good surprise back': 'İyi sürprizi geri getir',
  'Without the good-surprise signal, the changes that need it don’t stick. Dotted threads show what a connection had with the signal and lacks without it. “Same” means the signal made no difference there.':
    'İyi sürpriz sinyali olmadan, ona ihtiyaç duyan değişiklikler kalıcı olmuyor. Noktalı iplikler, bir bağlantının sinyalle sahip olduğu ama sinyalsiz eksik kalan kısmı. “Aynı”, sinyalin orada bir fark yaratmadığı anlamına geliyor.',
  'Without the good-surprise signal, the changes that need it don’t stick. Each small line shows where a connection ended up with the signal, and the bar shows where it ends up without it. “Same” means the signal made no difference there.':
    'İyi sürpriz sinyali olmadan, ona ihtiyaç duyan değişiklikler kalıcı olmuyor. Her küçük çizgi bir bağlantının sinyalle nereye vardığını, çubuk da sinyalsiz nereye vardığını gösteriyor. “Aynı”, sinyalin orada bir fark yaratmadığı anlamına geliyor.',
  'How sure is science about this?': 'Bilim bundan ne kadar emin?',
  'An AI wrote this story and nothing checks its science. The app only checks that the brain areas exist, works out every strength itself and draws it.':
    'Bu hikâyeyi bir yapay zekâ yazdı ve bilimsel doğruluğunu hiçbir şey denetlemiyor. Uygulama yalnızca beyin bölgelerinin var olup olmadığına bakıyor, her gücü kendisi hesaplıyor ve çiziyor.',
  'Why the AI chose these areas': 'Yapay zekâ bu bölgeleri neden seçti',
  'The answer stopped early, so this is the part that arrived.': 'Cevap erken kesildi; bu, gelebilen kısmı.',
  'Evidence: {tier}.': 'Kanıt: {tier}.',
  'The story is a hand-written example; the app’s simple model worked out every strength.':
    'Bu hikâye elle yazılmış bir örnek; her gücü uygulamanın basit modeli hesapladı.',
  'The app’s simple model worked out every strength.': 'Her gücü uygulamanın basit modeli hesapladı.',
  'Replay': 'Yeniden oynat',
  'Try a built-in story': 'Hazır bir hikâye dene',
  'Try: riding a bike': 'Dene: bisiklete binmek',
  'Try: learning a name': 'Dene: bir isim öğrenmek',

  // ---- the close-up of one connection
  'Zoomed in · {n} of 3': 'Yakın plan · {n}/3',
  'One connection on {from} → {to}': '{from} → {to} yolundaki tek bir bağlantı',
  'You are zoomed in on one connection. One nerve cell sends signals here; the next one receives them.':
    'Tek bir bağlantıya yakınlaştın. Bir sinir hücresi buraya sinyal gönderiyor, sonraki hücre de bu sinyalleri alıyor.',
  'A signal arrives, and the sending cell releases tiny chemical packets across a narrow gap.':
    'Bir sinyal geliyor ve gönderen hücre dar bir aralığın öbür yanına minicik kimyasal paketler bırakıyor.',
  'The change was marked, but no good surprise followed, so it fades and nothing is added.':
    'Değişiklik işaretlendi ama ardından iyi bir sürpriz gelmedi; bu yüzden siliniyor ve hiçbir şey eklenmiyor.',
  'This connection can’t change right now: one end is switched off in Atlas.':
    'Bu bağlantı şu an değişemez: uçlarından biri Atlas’ta kapalı.',
  'This time some receivers are taken away, so the same signal has a smaller effect. Weakening is part of learning too.':
    'Bu sefer bazı alıcılar sökülüyor; aynı sinyalin etkisi küçülüyor. Zayıflamak da öğrenmenin bir parçası.',
  'A good-surprise signal (the purple blob) arrives too, so the change sticks: more receivers are added. The same signal now has a bigger effect.':
    'Bir iyi sürpriz sinyali (mor leke) de geliyor, bu yüzden değişiklik kalıcı oluyor: yeni alıcılar ekleniyor. Aynı sinyalin etkisi artık daha büyük.',
  'They land on receivers. After practice there are more receivers here, so the same signal has a bigger effect.':
    'Paketler alıcılara konuyor. Pratikten sonra burada daha çok alıcı var, bu yüzden aynı sinyalin etkisi daha büyük.',
  'Nothing changes here on this step.': 'Bu adımda burada hiçbir şey değişmiyor.',
  'Drawn far bigger than real: the gap is about 20 millionths of a millimetre. One drawn connection stands for many.':
    'Gerçeğinden çok daha büyük çizildi: aralık yaklaşık milimetrenin 20 milyonda biri kadar. Çizilen tek bağlantı birçok bağlantıyı temsil ediyor.',
  'Connection: a synapse': 'Bağlantı: bir sinaps',
  'Sending cell: the axon terminal, with its packets (vesicles) of glutamate': 'Gönderen hücre: glutamat paketleriyle (keseciklerle) akson ucu',
  'Gap: the synaptic cleft, about 20 nanometres wide': 'Aralık: sinaptik aralık, yaklaşık 20 nanometre genişliğinde',
  'Receivers: AMPA receptors on a dendritic spine, which also grows when the link strengthens':
    'Alıcılar: dendritik diken üzerindeki AMPA reseptörleri; bağlantı güçlenince diken de büyür',
  'Purple blob: a dopamine fibre; its signal decides whether the change sticks (a three-factor rule)':
    'Mor leke: bir dopamin lifi; değişikliğin kalıcı olup olmayacağına onun sinyali karar verir (üç etkenli kural)',
  'Back to the brain': 'Beyne dön',
  'Sending cell': 'Gönderen hücre',
  'Receiving cell': 'Alan hücre',
  'Gap': 'Aralık',
  'Receivers': 'Alıcılar',

  // ---- "Details for the curious" (side panel)
  'Writing your own stories uses <span class="mono">{model}</span> with your OpenRouter key, which stays in this browser.':
    'Kendi hikâyelerin <span class="mono">{model}</span> ile, senin OpenRouter anahtarınla yazılır; anahtar bu tarayıcıda kalır.',
  'No AI key connected: you can watch the built-in stories.': 'Bağlı bir yapay zekâ anahtarı yok: hazır hikâyeleri izleyebilirsin.',
  'Details for the curious: the numbers behind the story.': 'Meraklısına ayrıntılar: hikâyenin ardındaki sayılar.',
  'Pick a story first. Its numbers, “what if” sliders and connection table appear here.':
    'Önce bir hikâye seç. Sayıları, “ya şöyle olsaydı” kaydırıcıları ve bağlantı tablosu burada görünür.',
  'AI key settings': 'Yapay zekâ anahtarı ayarları',
  'How this model works': 'Bu model nasıl çalışır',
  'What if': 'Ya şöyle olsaydı',
  'Good-surprise signal (dopamine)': 'İyi sürpriz sinyali (dopamin)',
  'direction only': 'yalnızca yön',
  'Stress (cortisol)': 'Stres (kortizol)',
  'Re-runs the app’s simple model instantly; nothing is sent to the AI.':
    'Uygulamanın basit modelini anında yeniden çalıştırır; yapay zekâya hiçbir şey gönderilmez.',
  'Switched off in Atlas: {names}.': 'Atlas’ta kapalı: {names}.',
  'Nothing switched off in Atlas.': 'Atlas’ta kapalı bölge yok.',
  'Switch areas off in Atlas': 'Atlas’ta bölge kapat',
  'Connection strengths': 'Bağlantı güçleri',
  'Link': 'Bağlantı',
  'Strength (0–1)': 'Güç (0–1)',
  'Rule': 'Kural',
  'end {w}': 'son {w}',
  'How much changed, step by step': 'Adım adım ne kadar değişti',
  'How much the connections changed, step by step': 'Bağlantıların adım adım ne kadar değiştiği',
  'Left to right: practice. Up: how far the connections have moved toward where the story takes them. The app’s simple model, not measured.':
    'Soldan sağa: pratik. Yukarı doğru: bağlantıların, hikâyenin onları götürdüğü yere ne kadar yaklaştığı. Uygulamanın basit modeli; ölçüm değil.',
  'Dashed: without your “what if” changes.': 'Kesikli çizgi: senin “ya şöyle olsaydı” değişikliklerin olmadan.',
  'Why these areas': 'Neden bu bölgeler',
  'Written by <span class="mono">{model}</span> · its own confidence {c}': 'Yazan: <span class="mono">{model}</span> · kendi güven düzeyi {c}',
  'Written by <span class="mono">{model}</span> · no confidence given': 'Yazan: <span class="mono">{model}</span> · güven düzeyi belirtmedi',
  'Hand-written example': 'Elle yazılmış örnek',
  'Ignored: {list}': 'Yok sayılanlar: {list}',
  '{n} unknown region': '{n} bilinmeyen bölge',
  '{n} unknown regions': '{n} bilinmeyen bölge',
  '{n} unusable line': '{n} kullanılamayan satır',
  '{n} unusable lines': '{n} kullanılamayan satır',
  '{n} unusable link': '{n} kullanılamayan bağlantı',
  '{n} unusable links': '{n} kullanılamayan bağlantı',
  '{n} unusable change': '{n} kullanılamayan değişiklik',
  '{n} unusable changes': '{n} kullanılamayan değişiklik',
  '{n} empty step': '{n} boş adım',
  '{n} empty steps': '{n} boş adım',
  '{n} over the size limit': 'boyut sınırını aşan {n} öğe',
  '{n} direction corrected to match the mechanism': 'mekanizmaya uysun diye düzeltilen {n} yön',
  '{n} directions corrected to match the mechanism': 'mekanizmaya uysun diye düzeltilen {n} yön',
  '{n} over-long text shortened': 'kısaltılan {n} uzun metin',
  '{n} over-long texts shortened': 'kısaltılan {n} uzun metin',
  'Some wording reads like medical advice. It isn’t; this is a teaching sketch.':
    'Bazı ifadeler tıbbi tavsiye gibi okunuyor. Değil; bu bir öğretim taslağı.',

  // ---- on the brain, and messages
  '{name} (off)': '{name} (kapalı)',
  '{name} · science name: {sci}': '{name} · bilimsel adı: {sci}',
  '{name} is not part of this story.': '{name} bu hikâyenin parçası değil.',
  '{body} Nothing was sent anywhere.': '{body} Hiçbir yere hiçbir şey gönderilmedi.',
  'Here is the closest built-in example instead.': 'Onun yerine en yakın hazır örnek burada.',
  'The AI didn’t answer within 12 seconds.': 'Yapay zekâ 12 saniye içinde cevap vermedi.',
  'This page can’t reach the AI right now (blocked here, or no network).': 'Bu sayfa şu an yapay zekâya ulaşamıyor (burada engelli ya da ağ yok).',
  'The AI service returned an error.': 'Yapay zekâ hizmeti bir hata döndürdü.',
  'The AI’s answer couldn’t be used.': 'Yapay zekânın cevabı kullanılamadı.',
  'Type something you are learning first.': 'Önce öğrendiğin bir şeyi yaz.',
  'This is the closest built-in example. It wasn’t written for your words.': 'Bu, en yakın hazır örnek. Senin sözlerin için yazılmadı.',
  'This preview can’t reach the AI. Open the hosted version to write your own story. Here is the closest built-in example.':
    'Bu önizleme yapay zekâya ulaşamıyor. Kendi hikâyeni yazmak için yayındaki sürümü aç. En yakın hazır örnek burada.',
  'Stopped. Showing what arrived.': 'Durduruldu. Gelen kısım gösteriliyor.',
  'The answer stopped early; showing what arrived.': 'Cevap erken kesildi; gelen kısım gösteriliyor.',
  'Stopped before anything arrived.': 'Hiçbir şey gelmeden durduruldu.',

  // ---- the Diagram view
  'one shape = one brain area': 'bir şekil = bir beyin bölgesi',
  'more threads = stronger': 'daha çok iplik = daha güçlü',
  'warm = added this step': 'sıcak = bu adımda eklendi',
  'dotted = lost this step': 'noktalı = bu adımda eksildi',
  'grey dotted = switched off': 'gri noktalı = kapalı',
  'warm = added along the way': 'sıcak = yol boyunca eklendi',
  'dotted = lost along the way': 'noktalı = yol boyunca eksildi',
  'warm = more than with the signal': 'sıcak = sinyalliden fazla',
  'dotted = lost without the signal': 'noktalı = sinyalsiz eksildi',
  'Shapes not to scale, each from one side of the brain; the real brain uses many more areas.':
    'Şekiller ölçekli değil, her biri beynin tek bir yarısından; gerçek beyin çok daha fazla bölge kullanır.',
  'The whole story; this step’s links are the bright ones. Shapes not to scale, from one side of the brain.':
    'Hikâyenin tamamı; parlak olanlar bu adımın bağlantıları. Şekiller ölçekli değil, beynin tek bir yarısından.',
  'The whole story, start to end. Shapes not to scale, from one side of the brain; the real brain uses many more areas.':
    'Hikâyenin baştan sona tamamı. Şekiller ölçekli değil, beynin tek bir yarısından; gerçek beyin çok daha fazla bölge kullanır.',
  'Not to scale, one side of the brain; the real brain uses many more areas.':
    'Ölçekli değil, beynin tek yarısı; gerçek beyin çok daha fazla bölge kullanır.',
  'The whole story; this step’s links are the bright ones. Not to scale, one side of the brain.':
    'Hikâyenin tamamı; parlak olanlar bu adımın bağlantıları. Ölçekli değil, beynin tek yarısı.',
  'The whole story, start to end. Not to scale, one side of the brain; the real brain uses many more areas.':
    'Hikâyenin baştan sona tamamı. Ölçekli değil, beynin tek yarısı; gerçek beyin çok daha fazla bölge kullanır.',
  'Show the whole story': 'Hikâyenin tamamını göster',
  'Show just this step': 'Yalnızca bu adımı göster',
  'Whole story': 'Tüm hikâye',
  'Just this step': 'Yalnızca bu adım',
  'replaying in sleep': 'uykuda yeniden oynatıyor',

  // ---- mechanisms and the validator's own words (src/llm/plasticity-llm.js)
  'used together → stronger': 'birlikte çalışır → güçlenir',
  'used less → weaker': 'az kullanılır → zayıflar',
  'a good surprise makes it stick': 'iyi bir sürpriz kalıcı kılar',
  'worse than expected → weaker': 'beklenenden kötü → zayıflar',
  'mistakes tune it': 'hatalar ayarlar',
  'replayed in sleep': 'uykuda yeniden oynatılır',
  'gets weaker': 'zayıflar',
  'gets stronger': 'güçlenir',
  'long-term potentiation (LTP)': 'uzun süreli güçlenme (LTP)',
  'long-term depression (LTD)': 'uzun süreli zayıflama (LTD)',
  'Dopamine-gated': 'Dopamine bağlı',
  'dopamine-gated (three-factor) learning': 'dopamine bağlı (üç etkenli) öğrenme',
  'Error-driven': 'Hataya dayalı',
  'error-driven learning': 'hataya dayalı öğrenme',
  'Sleep replay': 'Uykuda yeniden oynatma',
  'memory replay and consolidation': 'bellekte yeniden oynatma ve pekiştirme',
  'These areas work at the same moment, so the link between them gets stronger.': 'Bu bölgeler aynı anda çalışıyor, bu yüzden aralarındaki bağlantı güçleniyor.',
  'This link is used less, so it gets weaker.': 'Bu bağlantı daha az kullanılıyor, bu yüzden zayıflıyor.',
  'A good surprise comes soon after, so this change sticks.': 'Hemen ardından iyi bir sürpriz geliyor, bu yüzden bu değişiklik kalıcı oluyor.',
  'Things turn out worse than expected, so this link gets weaker.': 'İşler beklenenden kötü gidiyor, bu yüzden bu bağlantı zayıflıyor.',
  'A mistake signal tunes this link, and here it gets stronger.': 'Bir hata sinyali bu bağlantıyı ayarlıyor; burada bağlantı güçleniyor.',
  'A mistake signal weakens the link that led to the mistake.': 'Bir hata sinyali, hataya yol açan bağlantıyı zayıflatıyor.',
  'During sleep the memory hub replays the day, and this link slowly gets stronger.': 'Uykuda hafıza merkezi günü yeniden oynatıyor ve bu bağlantı yavaş yavaş güçleniyor.',
  'This link gets stronger with practice.': 'Bu bağlantı pratikle güçleniyor.',
  'This link gets weaker.': 'Bu bağlantı zayıflıyor.',
  'Step {n}': '{n}. adım',
  'The model’s answer could not be used (no recognised regions or changes).': 'Modelin cevabı kullanılamadı (tanınan bir bölge ya da değişiklik yok).',
  'The model didn’t answer within {s} seconds.': 'Model {s} saniye içinde cevap vermedi.',
  'The request was cancelled.': 'İstek iptal edildi.',
  'The answer was too long.': 'Cevap çok uzundu.',
  'The answer stopped before anything usable arrived.': 'Cevap, işe yarar bir şey gelmeden kesildi.',

  // ---- How it works: the Plasticity tab
  '<strong>Plasticity</strong> shows how practice changes the connections between brain regions. A language model (with your own key) or a hand-written example chooses the story; this app computes every number.':
    '<strong>Plastisite</strong>, pratiğin beyin bölgeleri arasındaki bağlantıları nasıl değiştirdiğini gösterir. Hikâyeyi bir dil modeli (kendi anahtarınla) ya da elle yazılmış bir örnek seçer; her sayıyı bu uygulama hesaplar.',
  'Real physiology': 'Gerçek fizyoloji',
  'Long-term potentiation and depression exist and are well studied, first in hippocampal slices (Bliss &amp; Lømo 1973).':
    'Uzun süreli güçlenme ve zayıflama gerçekten vardır ve iyi incelenmiştir; ilk olarak hipokampus kesitlerinde (Bliss ve Lømo 1973).',
  'With LTP, dendritic spines enlarge and gain AMPA receptors (Matsuzaki et al. 2004). The close-up shows this receiving-side change.':
    'LTP ile dendritik dikenler büyür ve yeni AMPA reseptörleri kazanır (Matsuzaki ve ark. 2004). Yakın plan, alan taraftaki bu değişikliği gösterir.',
  'Dopamine neurons signal reward prediction error (Schultz et al. 1997) and gate corticostriatal plasticity: a three-factor learning rule.':
    'Dopamin nöronları ödül tahmin hatasını bildirir (Schultz ve ark. 1997) ve korteks ile striatum arasındaki plastisitenin kapısını açar: üç etkenli bir öğrenme kuralı.',
  'Cerebellar learning uses climbing-fibre error signals (Ito).': 'Beyincikteki öğrenme, tırmanıcı liflerin taşıdığı hata sinyallerini kullanır (Ito).',
  'The hippocampus replays recent experience during sleep (Wilson &amp; McNaughton 1994).': 'Hipokampus yakın zamandaki deneyimleri uykuda yeniden oynatır (Wilson ve McNaughton 1994).',
  'The hippocampus is needed for new facts but not new motor skills (H.M.: Scoville &amp; Milner 1957; Milner 1962).':
    'Yeni bilgiler için hipokampus gerekir, yeni hareket becerileri için gerekmez (H.M.: Scoville ve Milner 1957; Milner 1962).',
  'One glowing link stands for millions of synapses along a route.': 'Parlayan tek bir bağlantı, bir yol boyunca milyonlarca sinapsı temsil eder.',
  '"Strength" is a single number; real connections change in many ways.': '“Güç” tek bir sayı; gerçek bağlantılar pek çok şekilde değişir.',
  'A step of the story has no real duration.': 'Hikâyenin bir adımının gerçek bir süresi yok.',
  'The synaptic cleft is drawn about 3 million times too wide (the real gap is about 20 nm).': 'Sinaptik aralık yaklaşık 3 milyon kat daha geniş çizildi (gerçek aralık yaklaşık 20 nm).',
  'Release probability is fixed in the drawing.': 'Çizimde salınım olasılığı sabit.',
  'On screen, regions have everyday names ("memory hub"); the science names are one tap away under "More".':
    'Ekranda bölgelerin gündelik adları var (“hafıza merkezi”); bilimsel adlar “Ayrıntılar” altında, bir dokunuş uzakta.',
  'The rule (a textbook soft-bounded update, not fitted to data)': 'Kural (ders kitabındaki yumuşak sınırlı güncelleme; verilere göre ayarlanmadı)',
  'up: Δw = +η · a · g · (1 − w)': 'artış: Δw = +η · a · g · (1 − w)',
  'down: Δw = −η · a · g · (w − 0.02)': 'azalış: Δw = −η · a · g · (w − 0.02)',
  "η = 0.30 per round · a = the story's amount (0.1–1)": 'η = tur başına 0,30 · a = hikâyedeki miktar (0,1–1)',
  'The gate <code>g</code>: 0 if either end of the link is lesioned. LTP: 1, or 0.6 for hippocampal links when stress (cortisol) is above 0.5. LTD: 1. Dopamine-gated: dopamine ÷ 0.25, capped at 1.6 (halved if the VTA or substantia nigra is lesioned, 0 if both). Error-driven: 1 − performance (at least 0.15), so errors teach less as you improve. Sleep replay: 1 only in a sleep stage with the hippocampus intact.':
    'Kapı <code>g</code>: bağlantının uçlarından biri hasarlıysa 0. LTP: 1; stres (kortizol) 0,5’in üstündeyse hipokampus bağlantıları için 0,6. LTD: 1. Dopamine bağlı: dopamin ÷ 0,25, en çok 1,6 (VTA ya da substantia nigra hasarlıysa yarıya iner, ikisi birden hasarlıysa 0). Hataya dayalı: 1 − başarı (en az 0,15); yani sen geliştikçe hatalar daha az öğretir. Uykuda yeniden oynatma: yalnızca hipokampus sağlamken bir uyku aşamasında 1.',
  'Each step of the story is one stage, which may hold several practice rounds; the bars on the card show the strength before and after the whole step. The learning curve (under "Details for the curious") is the mean progress of every changed link toward its target. It is a readout of this toy model, not a measured learning curve.':
    'Hikâyenin her adımı bir aşamadır ve birkaç pratik turu içerebilir; karttaki çubuklar gücü adımın tamamından önce ve sonra gösterir. Öğrenme eğrisi (“Meraklısına ayrıntılar” altında), değişen her bağlantının hedefine doğru ortalama ilerlemesidir. Bu oyuncak modelin bir çıktısıdır, ölçülmüş bir öğrenme eğrisi değil.',
  'Not modelled': 'Modelde olmayanlar',
  'Spike timing (no STDP window), individual synapses or neurons.': 'Sinir atımlarının zamanlaması (STDP penceresi yok), tek tek sinapslar ya da nöronlar.',
  'Forgetting between sessions (except LTD the story asks for), metaplasticity, homeostatic scaling, interference between memories.':
    'Oturumlar arasında unutma (hikâyenin istediği LTD dışında), metaplastisite, homeostatik ölçekleme, anılar arasındaki ket vurma (karışma).',
  'Real time constants, and noradrenaline, serotonin or acetylcholine effects.': 'Gerçek zaman sabitleri ve noradrenalin, serotonin ya da asetilkolinin etkileri.',
  'Whether a route really exists: the app only checks that the region ids are real.': 'Bir yolun gerçekten var olup olmadığı: uygulama yalnızca bölge kimliklerinin gerçek olduğuna bakar.',
  'Written by the language model vs computed by the app': 'Dil modelinin yazdıkları ve uygulamanın hesapladıkları',
  'The model chooses the regions, the routes, the mechanism per stage, the relative amounts and all the words. It can be wrong, and nothing checks the science. The app validates the structure, maps every region to its everyday name itself, computes every weight, the curve and the lesion and dopamine effects, and draws everything.':
    'Bölgeleri, yolları, her aşamanın mekanizmasını, göreli miktarları ve bütün sözcükleri model seçer. Yanılabilir ve bilimsel doğruluğunu hiçbir şey denetlemez. Uygulama yapıyı doğrular, her bölgeye gündelik adını kendisi verir, her ağırlığı, eğriyi, hasar ve dopamin etkilerini hesaplar ve her şeyi çizer.',
};

/**
 * The built-in stories (PLX_ARCHETYPES) by id: only the display fields i18n-data.js lets through
 * (I18N_FIELDS.ARCHETYPES, and each link's `role`, each stage's `label` / `plain` / `text`, by position).
 * The plain level stays inside the validator's limits: label ≤ 40, plain ≤ 140, hook ≤ 90 characters.
 */
export const I18N_TRD_ARCHETYPES = {
  name: {
    chip: 'Yeni bir isim öğrenmek',
    sub: 'bir bilgi',
    title: 'Yeni bir arkadaşın adını öğrenmek',
    hook: 'Yeni biriyle tanışıyorsun ve adını duyuyorsun.',
    sure_plain: 'Yeni bilgileri öğrenmek için hafıza merkezinin gerektiğini, bu merkezi hasar görmüş insanlar gösterdi. Tek tek bağlantıların güçlendiği tablo ise çoğunlukla hayvanların beyin dokusundan geliyor. Eski anıların bir gün bu merkeze ihtiyaç duymayı bırakıp bırakmadığı hâlâ tartışmalı.',
    tier_reason: 'Hipokampusun gerekli olduğu hastalarda gösterildi (H.M., Scoville ve Milner 1957); sinaps düzeyindeki LTP tablosu kemirgen beyin kesitlerinden geliyor (Bliss ve Lømo 1973).',
    caveat: 'Anıların bir gün hipokampusa hiç ihtiyaç duymaz hâle gelip gelmediği hâlâ tartışmalı (standart pekiştirme kuramı ile çoklu iz kuramı).',
    links: [
      { role: 'yüz → hafıza merkezi' },
      { role: 'duyulan ad → hafıza merkezi' },
      { role: 'yüz → ad, doğrudan bir bağlantı' },
    ],
    stages: [
      { label: 'Bir kez duyuyorsun',
        plain: 'Yüz ve ad aynı anda geliyor; bu yüzden ikisini hafıza merkezine taşıyan bağlantılar güçleniyor.',
        text: 'Hafıza merkezi hipokampustur; yüz fusiform yüz alanından, ad Wernicke alanından gelir. Aynı anda çalışan bağlantılar güçlenir: uzun süreli güçlenme (LTP).' },
      { label: 'Adı tekrar söylüyorsun',
        plain: 'Adı her söylediğinde aynı bağlantılar yeniden çalışıyor ve biraz daha güçleniyor.',
        text: 'Adı hatırlamak (geri çağırma alıştırması) muhtemelen hipokampusa giden aynı yüz ve sözcük girdilerini yeniden çalıştırır ve onları daha da güçlendirir (LTP).' },
      { label: 'O gece, uykuda',
        plain: 'Sen uyurken hafıza merkezi yüzü ve adı yeniden oynatıyor. Bu muhtemelen yüzden ada doğrudan bir bağlantı kurulmasına yardım ediyor.',
        text: 'Derin uykuda hipokampus yakın zamandaki deneyimleri yeniden oynatır (bellekte yeniden oynatma). Bunun, korteksin yüzü ve adı daha doğrudan bağlamasına yardım ettiği düşünülüyor (sistem pekiştirmesi).' },
      { label: 'Bir hafta sonra',
        plain: 'Artık yüz, adı daha çok kendi başına hatırlatabiliyor; hafıza merkezine giden bağlantının önemi biraz azalabilir.',
        text: 'Hatırlama daha çok doğrudan kortikal yola dayanır, hipokampusa giden girdi bir ölçüde zayıflar (uzun süreli zayıflama, LTD). Bu devrin ne kadar tam olduğu hâlâ tartışmalı.' },
    ],
    takeaway: 'Yeni bir adı önce hafıza merkezi tutar. Uyku ve kullanımla beynin geri kalanı da onu öğrenir.',
    takeaway_detail: 'Önce hipokampus, sonra kortekse sistem pekiştirmesi. Kanıt: hasta H.M. ve kemirgenlerde LTP çalışmaları; devrin ne kadar tam olduğu hâlâ tartışmalı.',
    rationale: 'Hazır örnek, bu uygulama için elle yazıldı. Ders kitaplarındaki pekiştirme anlatımını izliyor.',
  },
  bike: {
    chip: 'Bisiklete binmek',
    sub: 'bir beceri',
    title: 'Bisiklete binmeyi öğrenmek',
    hook: 'İlk kez bir bisiklete biniyorsun.',
    sure_plain: 'Bunların çoğu, hayvanlarda göz hareketleri, uzanma ve manivelaya basma üzerine yapılan çalışmalardan geliyor. Bisiklete binmeyi bağlantı bağlantı inceleyen olmadı.',
    tier_reason: 'Beyincikte hataya dayalı öğrenme ve korteks ile striatum arasında dopaminin kapısını açtığı plastisite, büyük ölçüde hayvanlarda göz hareketleri, uzanma ve manivelaya basma üzerine yapılan çalışmalardan geliyor.',
    caveat: 'Bisiklete binmenin kendisi hiçbir zaman sinaps sinaps incelenmedi. Beyinciğin içinde değişiklik çoğunlukla paralel lif sinapslarında LTD biçiminde; burada girdi bağlantısının üzerine çiziliyor.',
    links: [
      { role: 'beden hissi → zamanlama ve denge merkezi' },
      { role: 'zamanlama düzeltmeleri → hareket alanı' },
      { role: 'hareket alanı → eylem seçme merkezi' },
    ],
    stages: [
      { label: 'Yalpalıyorsun',
        plain: 'Her yalpalama bir hata ve hata sinyali ona yol açan bağlantıları zayıflatıyor. Zayıflamak da öğrenmenin bir parçası.',
        text: 'Hata beyinciğe (tırmanıcı lifler yoluyla) ulaşır ve hatadan hemen önce çalışan girdileri zayıflatır: hataya dayalı öğrenme. Beyincikte bu çoğunlukla paralel lif sinapslarında LTD’dir.' },
      { label: 'Dengede kalmak iyi geliyor',
        plain: 'Dengede kalmak beklediğinden iyi gidiyor. Bu iyi sürpriz, işe yarayan hareketlerin güçlenmesine yardım ediyor.',
        text: 'Beklenenden iyi bir sonuç bir dopamin patlaması getirir; bu da yeni çalışmış motor korteks → striatum bağlantılarının güçlenmesine izin verir (üç etkenli kural). Kanıtlar çoğunlukla hayvanlardan.' },
      { label: 'İşin püf noktasını kapıyorsun',
        plain: 'Zamanlama ve denge merkezin artık seni yalpalamadan önce düzeltiyor; hareket alanına giden bağlantısı her sürüşte güçleniyor.',
        text: 'Beyincikten motor kortekse giden çıktı (talamus üzerinden) güçlenen bir bağlantı olarak çiziliyor (LTP); dopamin de motor korteks → striatum yolunu pekiştirmeyi sürdürüyor.' },
      { label: 'Kendi kendine işliyor',
        plain: 'Pek çok sürüşten sonra hareket bir alışkanlığa dönüşüyor. Az dikkatle işliyor ve artık iyi sürprize ihtiyaç duymuyor.',
        text: 'Çok pratikten sonra denetimin, ödüle artık bağlı olmayan striatumdaki alışkanlık devrelerine kaydığı düşünülüyor (motor korteks → striatum üzerinde LTP olarak çiziliyor).' },
    ],
    takeaway: 'Becerileri hatalar ve iyi sürprizler ayarlar; adları tutan hafıza merkezine çoğunlukla gerek kalmadan.',
    takeaway_detail: 'Beyincikte hataya dayalı öğrenme ve striatumda dopaminin kapısını açtığı öğrenme. Hasta H.M., hipokampusları olmadan da yeni bir hareket becerisi öğrenebildi (ayna çizimi, Milner 1962).',
    rationale: 'Hazır örnek, bu uygulama için elle yazıldı. H.M. yeni hareket becerilerini yine de öğrenebildi (ayna çizimi, Milner 1962); bu yol bu yüzden hipokampusa uğramıyor.',
  },
  bell: {
    sub: 'bir bağ',
    title: 'Bir ipucunun ödülü haber verdiğini öğrenmek',
    hook: 'Bir zil duyuyorsun, ardından yemek geliyor.',
    sure_plain: 'Bu, çoğunlukla hayvanlarda ödül sinyalleri üzerine yapılan çalışmalardan geliyor. İnsanlarda beyin taramaları benzer sinyaller gösteriyor, ama bağlantı düzeyindeki hikâye hayvanlardan çıkarılıyor.',
    tier_reason: 'Maymunlarda öğrenme ilerledikçe dopamin nöronları ateşlenmelerini ödülden ipucuna kaydırır (Schultz ve ark. 1997); amigdaladaki ipucu öğrenmesi kemirgenlerde koşullanma çalışmalarından geliyor.',
    caveat: 'İnsanlarda görüntüleme benzer sinyaller gösteriyor, ama sinaps düzeyindeki hikâye hayvanlardan çıkarılıyor.',
    links: [
      { role: 'ses → duygu merkezi' },
      { role: 'duygu merkezi → ödül merkezi' },
      { role: 'iyi sürpriz sinyali → ödül merkezi' },
    ],
    stages: [
      { label: 'Zil, sonra yemek',
        plain: 'Zilden sonra gelen yemek hoş bir sürpriz. Bu sürpriz, zilin bağlantılarının güçlenmesini sağlıyor.',
        text: 'Zilden sonra gelen yemek beklenenden iyidir; dopamin patlaması, zilin amigdalaya ve nükleus akumbense giden bağlantılarının güçlenmesine izin verir (üç etkenli kural).' },
      { label: 'Yalnızca zil',
        plain: 'Artık zil yemeği haber veriyor, yani yemek sürpriz değil. Sürpriz sinyali bu kez zil çalınca geliyor.',
        text: 'Zil yemeği haber vermeye başlayınca dopamin patlaması zile kayar, yemeğin kendisine verilen yanıt küçülür (ödül tahmin hatası). Beklenen bir ödül pek az şey öğretir.' },
    ],
    takeaway: 'Öğrenmeyi sürpriz yönlendirir: bir ödül beklenir hâle gelince daha az şey öğretir.',
    takeaway_detail: 'Ödül tahmin hatası: dopamin nöronları beklenmedik ödüllerde ateşlenir ve ipucu ödülü haber vermeye başlayınca ipucuna kayar (Schultz ve ark. 1997).',
    rationale: 'Hazır örnek, bu uygulama için elle yazıldı.',
  },
};
