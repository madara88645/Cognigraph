// Turkish for Scenario mode (src/modes/scenario.js), the Ask box (src/ui/ask.js, src/llm/ask.js), the
// reasons the OpenRouter client gives (src/llm/openrouter.js) and the local keyword rules' own text
// (src/llm/classify-local.js: its default steps and its rationale). Phase 6.
//   I18N_TR_SCENARIO   keyed by the English text, merged into the dictionary by i18nDict()
// The Turkish cue words the keyword rules match live in classify-local.js itself (LLM_PATH_CUES_TR,
// LLM_MOD_CUES_TR): they are logic, not display text. The prompts are never translated here; they ask
// the model for Turkish themselves (llmLanguageBlock).
// Only plain object literals: no top-level calls.

export const I18N_TR_SCENARIO = {
  // ---- the six examples (each Turkish text lands on the same moment and chemical as its English)
  'Academic Exam Stress': 'Sınav stresi',
  'Struggling to remember answers during a high-stakes final exam under extreme time pressure.':
    'Zaman baskısı altında, çok şeyin bağlı olduğu bir final sınavında cevapları hatırlamaya çalışmak.',
  'Deep Focus Study Session': 'Derin odaklanma',
  'Engrossed in writing a complex software algorithm, completely in the zone and ignoring distractions.':
    'Karmaşık bir yazılım algoritması yazmaya dalmak: tamamen akışta, dikkat dağıtan hiçbir şeyi duymadan.',
  'Creative Brainstorming': 'Yaratıcı beyin fırtınası',
  'Generating a flood of novel ideas for a new sci-fi story, jumping from concept to concept.':
    'Yeni bir bilimkurgu hikâyesi için bir fikirden ötekine atlayarak art arda yeni fikirler üretmek.',
  'Public Speaking Anxiety': 'Sahne kaygısı',
  'Stepping onto a stage in front of a thousand people, feeling a sudden surge of stage fright.':
    'Bin kişinin önünde sahneye çıkarken birden sahne korkusunun dalga gibi yükseldiğini hissetmek.',
  'Competitive Gaming Focus': 'Rekabetçi oyunda odak',
  'Playing a fast-paced multiplayer match, tracking multiple opponents and making split-second tactical decisions.':
    'Hızlı tempolu, çok oyunculu bir maçta birkaç rakibi aynı anda takip edip saniyeler içinde taktik kararlar vermek.',
  'Social Campfire': 'Kamp ateşi sohbeti',
  'Engaging in warm, relaxed storytelling with close friends around a campfire.':
    'Kamp ateşinin başında yakın arkadaşlarla sıcak, rahat bir sohbette hikâyeler anlatmak.',

  // ---- chemical names (bars) and their everyday names (the one-line summary)
  'Dopamine': 'Dopamin',
  'Acetylcholine': 'Asetilkolin',
  'Noradrenaline': 'Noradrenalin',
  'Serotonin': 'Serotonin',
  'Cortisol / stress': 'Kortizol / stres',
  'reward signal': 'ödül sinyali',
  'focus signal': 'odak sinyali',
  'alertness signal': 'uyanıklık sinyali',
  'mood signal': 'ruh hâli sinyali',
  'calming signal': 'sakinleştirici sinyal',
  'stress hormone': 'stres hormonu',
  'Brain chemistry: close to its usual level.': 'Beyin kimyası: her zamanki düzeyine yakın.',
  '{name} higher than usual': '{name} her zamankinden yüksek',
  '{name} lower than usual': '{name} her zamankinden düşük',
  'Brain chemistry: {list}.': 'Beyin kimyası: {list}.',
  'Assembled for one typed sentence, not measured. Treat the order as a sketch and any millisecond value as borrowed from lab group averages.':
    'Yazılan tek bir cümle için kuruldu, ölçülmedi. Sırayı bir taslak, milisaniye değerlerini de laboratuvardaki grup ortalamalarından ödünç alınmış say.',

  // ---- side panel
  'Scenario: a moment': 'Senaryo: bir an',
  'Describe a moment': 'Bir an yaz',
  'e.g. I walked into the exam and my mind went blank.': 'örn. Sınava girdim ve aklım bomboş kaldı.',
  'Run': 'Çalıştır',
  'This sounds like learning over time. Plasticity shows how connections change with practice.':
    'Bu, zamanla öğrenmeye benziyor. Plastisite, bağlantıların pratikle nasıl değiştiğini gösterir.',
  'Try Plasticity →': 'Plastisite’yi dene →',
  'Examples': 'Örnekler',
  'More examples': 'Diğer örnekler',
  'Practice over days, not one moment?': 'Tek bir an değil de günlere yayılan bir pratik mi?',
  'Connect AI': 'Yapay zekâyı bağla',
  'Asking <span class="mono">{model}</span>… <span class="muted">up to 20 s</span>':
    '<span class="mono">{model}</span> modeline soruluyor… <span class="muted">en çok 20 sn</span>',
  'AI': 'Yapay zekâ',
  'Built-in rules — the AI call did not go through.': 'Yerleşik kurallar: yapay zekâ çağrısı gerçekleşmedi.',
  'Not run.': 'Çalıştırılmadı.',
  'Nothing was sent anywhere.': 'Hiçbir yere bir şey gönderilmedi.',
  'writes a fresh sequence': 'yeni bir dizi yazar',
  'Built-in rules (no AI)': 'Yerleşik kurallar',

  // ---- the result card
  'Broken: {names} is switched off in Atlas': 'Bozuk: {names} Atlas’ta kapalı',
  'Broken: {names} are switched off in Atlas': 'Bozuk: {names} Atlas’ta kapalı',
  '~{s} s': '~{s} sn',
  'order only': 'yalnızca sıra',
  'One step goes through {names}, switched off in Atlas.': 'Bir adım, Atlas’ta kapatılan {names} üzerinden geçiyor.',
  '{n} steps go through {names}, switched off in Atlas.': '{n} adım, Atlas’ta kapatılan {names} üzerinden geçiyor.',
  'Those steps stay in the list, marked as broken. The brain-chemistry line is not adjusted, because nothing here models that.':
    'Bu adımlar listede kalır ve bozuk diye işaretlenir. Beyin kimyası satırı değiştirilmez, çünkü burada bunu modelleyen bir şey yok.',
  'removed 1 unrecognised region id': 'tanınmayan 1 bölge kimliği çıkarıldı',
  'removed {n} unrecognised region ids': 'tanınmayan {n} bölge kimliği çıkarıldı',
  'kept the first {n} steps': 'ilk {n} adım tutuldu',
  'removed 1 malformed step': 'bozuk 1 adım çıkarıldı',
  'removed {n} malformed steps': 'bozuk {n} adım çıkarıldı',
  'Hardening {list} from the model\'s reply.': 'Modelin yanıtı denetlendi: {list}.',
  'AI via OpenRouter': 'OpenRouter üzerinden yapay zekâ',
  'Built-in rules': 'Yerleşik kurallar',
  'confidence {n}': 'güven {n}',
  'intensity {n}': 'yoğunluk {n}',
  'confidence not given': 'güven belirtilmedi',
  'intensity not given': 'yoğunluk belirtilmedi',
  'not given': 'verilmedi',
  'The AI gave no brain chemistry numbers. The ticks mark the usual level.': 'Yapay zekâ beyin kimyası için sayı vermedi. Çizgiler her zamanki düzeyi gösteriyor.',
  'A row without a bar means the AI gave no number for it.': 'Çubuğu olmayan satır, yapay zekânın o değer için sayı vermediği anlamına gelir.',
  'Brain chemistry: the AI gave no numbers.': 'Beyin kimyası: yapay zekâ sayı vermedi.',
  'Brain chemistry: the AI gave only some numbers, and those are close to usual.': 'Beyin kimyası: yapay zekâ yalnızca bazı sayıları verdi, onlar da her zamanki düzeye yakın.',
  'Brain chemistry: {list}. The AI left some numbers out.': 'Beyin kimyası: {list}. Yapay zekâ bazı sayıları vermedi.',
  'Nothing to send: the AI gave no brain chemistry numbers.': 'Gönderilecek bir şey yok: yapay zekâ beyin kimyası için sayı vermedi.',
  'The wording drifted toward diagnosis or advice. Read it as a story about mechanisms only.':
    'İfadeler tanıya ya da tavsiyeye doğru kaydı. Bunu yalnızca mekanizmalar üzerine bir hikâye olarak oku.',
  'The closest moment we know: {title}': 'Bildiğimiz en yakın an: {title}',
  'Your scenario': 'Senin senaryon',
  'Written by an AI, not evidence': 'Yapay zekâ yazdı, kanıt değil',
  'Built-in rules, not evidence': 'Yerleşik kurallar, kanıt değil',
  'Play it on the brain': 'Beyinde oynat',
  'An AI wrote this: a plausible story, not a reading of anyone\'s brain. Only the region names were checked.':
    'Bunu bir yapay zekâ yazdı: akla yatkın bir hikâye, kimsenin beyninin okunması değil. Yalnızca bölge adları denetlendi.',
  'Keyword matching, not understanding: it picked the nearest of the eight built-in moments. With your own AI key (Settings) you get a sequence written for your sentence.':
    'Anlama değil, sözcük eşleştirme: sekiz hazır andan en yakınını seçti. Kendi yapay zekâ anahtarınla (Ayarlar) senin cümlene özel yazılmış bir dizi alırsın.',
  'More: brain chemistry, reasoning, Neurons': 'Ayrıntılar: beyin kimyası, gerekçe, Nöronlar',
  'Brain chemistry (neuromodulators)': 'Beyin kimyası (nöromodülatörler)',
  'Past the tick = more in play than usual, not a dose.': 'Çizginin ötesi = her zamankinden daha etkin demek, bir doz değil.',
  'Why these regions': 'Neden bu bölgeler',
  '(no rationale returned)': '(gerekçe gelmedi)',
  'Send these chemicals to Neurons': 'Bu kimyasalları Nöronlar’a gönder',
  'This scenario': 'Bu senaryo',

  // ---- the opening card
  'What happens in my brain in this moment?': 'Bu anda beynimde neler oluyor?',
  'a plausible story, not evidence': 'akla yatkın bir hikâye, kanıt değil',
  'Type a moment, or pick an example. You get the parts of the brain that join in, in order, and can play them on the brain at your own pace.':
    'Bir an yaz ya da bir örnek seç. Devreye giren beyin bölgelerini sırasıyla görürsün ve onları kendi hızında beyinde oynatabilirsin.',
  'Type a moment or pick an example': 'Bir an yaz ya da örnek seç',
  'Not evidence. Without an AI key, built-in rules pick the closest of eight textbook moments; with your own key, an AI writes one for your words.':
    'Kanıt değil. Yapay zekâ anahtarı yoksa yerleşik kurallar sekiz ders kitabı anından en yakınını seçer; kendi anahtarınla bir yapay zekâ senin sözlerine özel bir tane yazar.',
  'How each engine works': 'İki yol nasıl çalışır',
  'With no key it is a <strong>local keyword heuristic</strong>: it matches your words against the eight built-in pathways and a small lexicon, and tells you which words it matched.':
    'Anahtar yoksa bu <strong>yerleşik bir sözcük eşleştirme kuralı</strong>: sözcüklerini sekiz hazır yolakla ve küçük bir sözlükle eşleştirir, hangi sözcüklerin eşleştiğini de söyler. Türkçe ve İngilizce sözcükleri tanır.',
  'With your own OpenRouter key it asks a <strong>language model</strong>, then drops anything this app cannot verify: unknown region ids, out-of-range numbers, missing fields.':
    'Kendi OpenRouter anahtarınla bir <strong>dil modeline</strong> sorar, sonra uygulamanın doğrulayamadığı her şeyi atar: bilinmeyen bölge kimlikleri, aralık dışı sayılar, eksik alanlar.',

  // ---- replay row and toasts
  'Watch it play by itself': 'Kendi kendine oynamasını izle',
  'Nothing to replay yet.': 'Henüz oynatılacak bir şey yok.',
  'This result has no usable steps to replay.': 'Bu sonuçta oynatılabilecek bir adım yok.',
  'Run a scenario first.': 'Önce bir senaryo çalıştır.',
  'Neurons mode is not available.': 'Nöronlar modu kullanılamıyor.',
  'Neurons mode was not ready for the profile.': 'Nöronlar modu profil için hazır değildi.',
  'Describe a moment first.': 'Önce bir an yaz.',
  'AI call failed — showing the built-in rules.': 'Yapay zekâ çağrısı başarısız oldu; yerleşik kurallar gösteriliyor.',
  '{name} — run a scenario to see it in a sequence.': '{name}: bir dizi içinde görmek için bir senaryo çalıştır.',

  // ---- engine notes
  'The LLM request timed out after 20 seconds, so the local heuristic ran instead.':
    'Yapay zekâ isteği 20 saniye içinde yanıt alamadı, bu yüzden onun yerine yerleşik kurallar çalıştı.',
  'The LLM path is blocked in this sandbox — open the hosted version or the local file. The heuristic still works.':
    'Yapay zekâ yolu bu korumalı ortamda engelli: barındırılan sürümü ya da yerel dosyayı aç. Yerleşik kurallar yine çalışır.',
  'The LLM call failed for an unknown reason.': 'Yapay zekâ çağrısı bilinmeyen bir nedenle başarısız oldu.',
  '{reason} The local heuristic ran instead.': '{reason} Onun yerine yerleşik kurallar çalıştı.',
  'Built-in keyword rules: no AI connected. Connect AI in Settings for a sequence written for your words.':
    'Yerleşik sözcük kuralları: bağlı bir yapay zekâ yok. Sözlerine özel yazılmış bir dizi için Ayarlar’dan yapay zekâyı bağla.',
  'Unexpected error while calling OpenRouter.': 'OpenRouter çağrılırken beklenmedik bir hata oldu.',
  'Written by {model} through OpenRouter, then filtered.': '{model} tarafından OpenRouter üzerinden yazıldı, sonra süzüldü.',
  'unknown error': 'bilinmeyen hata',

  // ---- refusals (nothing is sent anywhere when these show)
  'This isn’t something to simulate': 'Bu, canlandırılacak bir şey değil',
  'This reads as being about your own wellbeing, and an educational simulation can’t help with that. If you’re struggling, please reach out to someone you trust or a local helpline.':
    'Yazdıkların senin kendi iyi oluşunla ilgili görünüyor ve eğitim amaçlı bir simülasyon bu konuda yardımcı olamaz. Zor bir dönemden geçiyorsan lütfen güvendiğin biriyle ya da bulunduğun yerdeki bir yardım hattıyla konuş.',
  'CogniGraph does not diagnose or advise on health. Try describing an everyday moment instead.':
    'CogniGraph tanı koymaz, sağlıkla ilgili öneri de vermez. Bunun yerine gündelik hayattan bir an yazmayı dene.',

  // ---- Ask box (src/ui/ask.js)
  '{pathway} · step {n}': '{pathway} · {n}. adım',
  'Nothing selected — click a region, a pathway step or run a scenario first.':
    'Hiçbir şey seçili değil: önce bir bölgeye ya da bir yolak adımına tıkla veya bir senaryo çalıştır.',
  'ask|About': 'Konu:',
  'Open this step in Pathways': 'Bu adımı Yolaklar’da aç',
  'Open this region in Atlas': 'Bu bölgeyi Atlas’ta aç',
  'That did not work.': 'Bu işe yaramadı.',
  'From this app\'s data only': 'Yalnızca bu uygulamanın verilerinden',
  'Not grounded in the app\'s data': 'Uygulamanın verilerine dayanmıyor',
  'Cited {ids}, which is not in this app\'s data.': '{ids} kaynağını gösterdi, ama bu, uygulamanın verilerinde yok.',
  'Asking the model…': 'Modele soruluyor…',
  'Ask about this record…': 'Bu kayıt hakkında sor…',
  'Ask about the selected record': 'Seçili kayıt hakkında sor',
  'Add an OpenRouter key in Settings to ask about what is on screen.':
    'Ekrandakiler hakkında soru sormak için Ayarlar’a bir OpenRouter anahtarı ekle.',
  'Open Settings': 'Ayarları aç',
  'Open {title} in Pathways.': '“{title}” anını Yolaklar’da aç.',
  'That citation does not point anywhere in this app.': 'Bu kaynak gösterimi uygulamada hiçbir yere götürmüyor.',
  'Type a question first.': 'Önce bir soru yaz.',
  'Select a region, a pathway step or run a scenario first.': 'Önce bir bölge ya da yolak adımı seç veya bir senaryo çalıştır.',
  'Ask needs an OpenRouter key — add one in Settings.': 'Sor özelliği için bir OpenRouter anahtarı gerekir; Ayarlar’dan ekle.',
  'Unexpected error while asking.': 'Soru sorulurken beklenmedik bir hata oldu.',
  'The request timed out after 20 seconds.': 'İstek 20 saniye içinde yanıt alamadı.',

  // ---- reasons from the OpenRouter client (src/llm/openrouter.js, src/llm/ask.js)
  'The model returned an empty answer.': 'Model boş bir yanıt döndürdü.',
  'OpenRouter rejected the key (HTTP {status}). Check it in Settings.': 'OpenRouter anahtarı reddetti (HTTP {status}). Ayarlar’dan kontrol et.',
  'OpenRouter rejected the key (HTTP {status}). Check it in Scenario settings.': 'OpenRouter anahtarı reddetti (HTTP {status}). Ayarlar’dan kontrol et.',
  'OpenRouter says this account has no credit left (HTTP 402).': 'OpenRouter bu hesapta kredi kalmadığını söylüyor (HTTP 402).',
  'OpenRouter does not know that model id (HTTP 404). Pick another one in Settings.':
    'OpenRouter bu model kimliğini tanımıyor (HTTP 404). Ayarlar’dan başka bir model seç.',
  'OpenRouter does not know that model id (HTTP 404). Pick another one in settings.':
    'OpenRouter bu model kimliğini tanımıyor (HTTP 404). Ayarlar’dan başka bir model seç.',
  'OpenRouter timed out (HTTP 408).': 'OpenRouter zaman aşımına uğradı (HTTP 408).',
  'OpenRouter is rate-limiting this key (HTTP 429). Wait a moment and try again.':
    'OpenRouter bu anahtarın istek sayısını sınırlıyor (HTTP 429). Biraz bekle ve yeniden dene.',
  'OpenRouter had a server error (HTTP {status}). Not your fault; try again shortly.':
    'OpenRouter’da bir sunucu hatası oldu (HTTP {status}). Senin hatan değil; birazdan yeniden dene.',
  'OpenRouter returned HTTP {status}.': 'OpenRouter HTTP {status} yanıtı döndürdü.',
  'No OpenRouter key. Add one in Settings to use Ask.': 'OpenRouter anahtarı yok. Sor özelliğini kullanmak için Ayarlar’dan bir tane ekle.',
  'Nothing is selected, so there is no record to ask about.': 'Hiçbir şey seçili değil, bu yüzden sorulacak bir kayıt yok.',
  'This environment has no fetch, so Ask is unavailable.': 'Bu ortamda fetch yok, bu yüzden Sor özelliği kullanılamıyor.',
  'The request was cancelled or timed out.': 'İstek iptal edildi ya da zaman aşımına uğradı.',
  'Could not reach openrouter.ai — the request was blocked before it left the page, or the network is down.':
    'openrouter.ai’ye ulaşılamadı: istek sayfadan çıkmadan engellendi ya da ağ bağlantısı yok.',
  'OpenRouter sent a reply this app could not read.': 'OpenRouter, bu uygulamanın okuyamadığı bir yanıt gönderdi.',
  'OpenRouter sent a reply that was not JSON.': 'OpenRouter, JSON olmayan bir yanıt gönderdi.',
  'OpenRouter returned no message content.': 'OpenRouter’ın yanıtında ileti içeriği yoktu.',
  'The model did not return usable JSON.': 'Model kullanılabilir bir JSON döndürmedi.',
  'The model returned no steps this app could use (no recognised region ids).':
    'Model, bu uygulamanın kullanabileceği hiçbir adım döndürmedi (tanınan bölge kimliği yok).',
  'No OpenRouter key. Add one in Scenario settings, or keep using the local heuristic.':
    'OpenRouter anahtarı yok. Ayarlar’dan bir tane ekle ya da yerleşik kurallarla devam et.',
  'Nothing to classify — describe a moment first.': 'Sınıflandırılacak bir şey yok: önce bir an yaz.',
  'This environment has no fetch, so the LLM path is unavailable.': 'Bu ortamda fetch yok, bu yüzden yapay zekâ yolu kullanılamıyor.',

  // ---- the local keyword rules (src/llm/classify-local.js)
  'threat and pressure': 'tehdit ve baskı',
  'prolonged load': 'uzun süren yük',
  'reward and novelty': 'ödül ve yenilik',
  'social warmth': 'sosyal sıcaklık',
  'sustained focus': 'uzun süreli odak',
  'alertness and speed': 'uyanıklık ve hız',
  'calm and rest': 'sakinlik ve dinlenme',
  'movement and effort': 'hareket ve çaba',
  'Whatever the moment looks like arrives in primary visual cortex, which pulls out edges, contrast and orientation before anything is recognised.':
    'Anın görüntüsü önce birincil görme korteksine ulaşır; burası, bir şey tanınmadan önce kenarları, kontrastı ve yönelimi ayıklar.',
  'Almost every everyday episode starts with sensory cortex, so this is the safe first step when the description does not name a specific task.':
    'Gündelik anların neredeyse hepsi duyusal korteksle başlar; anlattığın an belirli bir iş söylemiyorsa en güvenli ilk adım budur.',
  'The thalamus keeps relaying and gating what reaches cortex, letting some signals through and damping others.':
    'Talamus, kortekse ulaşan bilgiyi aktarmayı ve süzmeyi sürdürür: bazı sinyalleri geçirir, bazılarını bastırır.',
  'It is the traffic control point for nearly all sensory input, so its state shapes how much of the moment gets processed at all.':
    'Neredeyse tüm duyusal girdinin trafik denetim noktasıdır; bu yüzden durumu, anın ne kadarının işleneceğini belirler.',
  'Posterior parietal cortex assembles the pieces into a spatial picture of where things are relative to the body.':
    'Arka parietal korteks parçaları birleştirip şeylerin bedene göre nerede durduğunu gösteren uzamsal bir resim kurar.',
  'Orienting to a scene is a general-purpose step that shows up in most tasks, whether or not they involve movement.':
    'Bir sahneye yönelmek, hareket içersin ya da içermesin çoğu işte görülen genel amaçlı bir adımdır.',
  'Dorsolateral prefrontal cortex holds the result in mind and decides what, if anything, to do about it.':
    'Dorsolateral prefrontal korteks sonucu akılda tutar ve bir şey yapılacaksa ne yapılacağına karar verir.',
  'This is where a perceived situation becomes something you can reason about, report or act on.':
    'Algılanan bir durum burada üzerine düşünebileceğin, anlatabileceğin ya da harekete geçebileceğin bir şeye dönüşür.',
  'The amygdala tags the situation as significant and signals the hypothalamus, which starts the slow hormonal stress response.':
    'Amigdala durumu önemli diye işaretler ve hipotalamusa sinyal gönderir; hipotalamus da yavaş, hormonal stres yanıtını başlatır.',
  'The description used stress words, so a salience-and-stress branch is more likely than a purely neutral pass.':
    'Anlattığın anda stres sözcükleri vardı; bu yüzden tamamen nötr bir geçişten çok, önem ve stres dalı daha olası.',
  'The locus coeruleus releases noradrenaline broadly across cortex, raising gain so strong signals stand out from weak ones.':
    'Locus coeruleus kortekse geniş çapta noradrenalin salar ve kazancı artırır; böylece güçlü sinyaller zayıflardan ayrışır.',
  'The description sounded urgent or fast, and this is the system usually invoked for that kind of vigilance.':
    'Anlattığın an acil ya da hızlı görünüyordu; bu tür bir tetikte olma hâli için genellikle bu sistemden söz edilir.',
  'Midbrain dopamine neurons and the nucleus accumbens respond to something better (or newer) than expected, biasing you towards approaching it.':
    'Orta beyindeki dopamin nöronları ve nükleus akumbens beklenenden daha iyi (ya da daha yeni) bir şeye yanıt verir ve seni ona yaklaşmaya yöneltir.',
  'The description mentioned reward or novelty, which is the usual trigger for this circuit in teaching examples.':
    'Anlattığın anda ödül ya da yenilik geçiyordu; öğretim örneklerinde bu devreyi genellikle bu tetikler.',
  'Anterior cingulate cortex tracks how much effort the task is costing and whether it is going wrong.':
    'Anterior singulat korteks, işin ne kadar çabaya mal olduğunu ve bir şeylerin ters gidip gitmediğini izler.',
  'The description was about focused effort, and effort monitoring usually rides alongside sustained attention.':
    'Anlattığın an odaklanmış çabayla ilgiliydi; çabayı izlemek genellikle uzun süreli dikkatle birlikte gider.',
  'Raphe serotonin and ventromedial prefrontal cortex settle the overall tone of the episode rather than any single computation.':
    'Rafe çekirdeklerinden gelen serotonin ve ventromedial prefrontal korteks, tek bir hesaplamadan çok anın genel tonunu ayarlar.',
  'The description was calm or social, which in teaching models is framed around slow, mood-setting systems.':
    'Anlattığın an sakin ya da sosyaldi; öğretim modellerinde bu, yavaş, ruh hâlini belirleyen sistemler üzerinden anlatılır.',
  'Widespread inhibition keeps the network quiet and stable rather than letting activity spread.':
    'Yaygın baskılama, etkinliğin yayılmasına izin vermek yerine ağı sakin ve dengeli tutar.',
  'The description sounded restful, and inhibitory tone is the usual shorthand for a settled network.':
    'Anlattığın an dinlendirici görünüyordu; yatışmış bir ağ için genellikle baskılayıcı tonustan (GABA tonusu) söz edilir.',
  'Nothing to work with yet': 'Henüz üzerinde çalışılacak bir şey yok',
  'A general cortical response': 'Genel bir kortikal yanıt',
  'There was nothing to read, so this is the default sketch: sensory cortex, thalamic relay, parietal orienting, prefrontal control, with every neuromodulator left at its resting value. Type a moment — a few sentences is plenty — and the cues in it will change both halves.':
    'Okunacak bir şey yoktu, bu yüzden bu varsayılan taslak: duyusal korteks, talamusta aktarım, parietal yönelim, prefrontal denetim; her nöromodülatör dinlenme değerinde. Bir an yaz (birkaç cümle yeter), içindeki ipuçları iki yarıyı da değiştirir.',
  '"{word}"': '“{word}”',
  'Those words look closest to the built-in pathway "{title}", so its steps are replayed as written.':
    'Bu sözcükler en çok hazır “{title}” yolağına benziyor, bu yüzden onun adımları yazıldığı gibi gösteriliyor.',
  'Nothing matched a built-in pathway closely enough, so the steps are a generic {chain} sketch rather than a claim about this particular moment.':
    'Hiçbir hazır yolak yeterince yakın değildi; bu yüzden adımlar bu ana dair bir iddia değil, genel bir {chain} taslağı.',
  'The modulator profile moved because of {cues} cues, with {mod} shifted furthest from its resting value.':
    'Kimyasal profil {cues} ipuçları nedeniyle değişti; dinlenme değerinden en çok uzaklaşan {mod} oldu.',
  'nothing': 'hiçbiri',
  'No modulator cues fired, so the profile is left at its resting values.':
    'Hiçbir kimyasal ipucu yakalanmadı, bu yüzden profil dinlenme değerlerinde kaldı.',
  'Matched on {cues}. {where} {mods} This is keyword matching, not a model of your brain.':
    'Eşleşen sözcükler: {cues}. {where} {mods} Bu bir sözcük eşleştirmesi, beyninin bir modeli değil.',
  'no specific keywords': 'belirgin bir sözcük yok',
};
