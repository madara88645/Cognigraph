// Turkish for the "How it works" drawer tabs (Timing, Equations, Metaphor, Glossary, Scenario) and the
// neuromodulator texts they share with Neurons mode (Phase 6).
//   I18N_TR_HOW                 the tabs' own words, keyed by the English text
//   I18N_TRD_NEUROMOD_UI        NEUROMOD_UI by key: name (shown via i18nModName) + caution/short/real/sim (overlaid)
//   I18N_TRD_NEURO_CONFIDENCE   NEUROMOD_DEFS confidence by modulator (shown via i18nNeuroConfidence; never overlaid)
//   I18N_TRD_PRESETS            NEURON_PRESETS by key: {name, note} (shown via i18nPreset; never overlaid)
//   I18N_TRD_PITFALLS           ACCURACY_PITFALLS, same order and length (overlaid)
//   I18N_TRD_MODEL_NOTE         the model description up to "Population:" (shown via i18nModelNote)
// `sim` follows "kaydırıcı" ("the slider"), so each one reads as the rest of that sentence.
// Only plain object literals: no top-level calls.

export const I18N_TR_HOW = {
  // ---- Neurons badges (neuroConfidenceBadge)
  'Metaphor': 'Benzetme',
  'Direct mechanism': 'Doğrudan mekanizma',

  // ---- Timing tab
  'Every Pathways step carries an <strong>approximate latency</strong>: how long after the trigger that stage is typically engaged.':
    'Yolaklar’daki her adımın bir <strong>yaklaşık gecikmesi</strong> vardır: o aşamanın tetikleyiciden ne kadar sonra devreye girdiği.',
  'They are <strong>group averages</strong> from specific lab paradigms, not constants a brain obeys.':
    'Bunlar belirli laboratuvar deneylerinden alınmış <strong>grup ortalamalarıdır</strong>, beynin uyduğu sabitler değil.',
  'The same person varies by tens of milliseconds from trial to trial.':
    'Aynı kişide bile süre, denemeden denemeye onlarca milisaniye değişir.',
  'Each step\'s <em>How we know</em> line names its evidence, or says the timing is estimated.':
    'Her adımın <em>Bunu nereden biliyoruz</em> satırı kanıtını adlandırır ya da zamanlamanın tahmini olduğunu söyler.',
  'Two journeys (motor learning, sleep) run over minutes to nights and are marked <strong>schematic</strong>.':
    'İki an (hareket öğrenme, uyku) dakikalardan gecelere uzanır ve <strong>şematik</strong> olarak işaretlenmiştir.',
  'Playback is not real time: each step is held 0.9-2.5 s on screen, schematic steps a flat 1.8 s.':
    'Oynatma gerçek zamanlı değildir: her adım ekranda 0,9-2,5 sn kalır, şematik adımlar ise sabit 1,8 sn.',
  'Markers still sit at their true latency along the track, even when the dwell time does not match.':
    'Ekranda kalma süresi uymasa bile işaretler zaman çizelgesinde gerçek gecikmelerinin olduğu yerde durur.',
  'Regions do not switch on and off, and the travelling dot links two hubs — it is not a spike.':
    'Bölgeler açılıp kapanmaz; ilerleyen nokta da iki merkezi birbirine bağlar, bir sinir atımı değildir.',

  // ---- Equations tab
  'Neurons mode runs 150 point neurons on the <strong>Izhikevich (2003)</strong> model: two equations per neuron, plus one reset rule.':
    'Nöronlar modu 150 nokta nöronu <strong>Izhikevich (2003)</strong> modeliyle çalıştırır: her nöron için iki denklem ve bir sıfırlama kuralı.',
  '<strong>v</strong> — membrane voltage in mV. Crossing +30 mV counts as a <span class="term" data-term="Action potential">spike</span>.':
    '<strong>v</strong>: mV cinsinden zar voltajı. +30 mV’yi aşmak bir <span class="term" data-term="Action potential">sinir atımı</span> sayılır.',
  '<strong>u</strong> — a slow negative feedback term. Plainest word for it: tiredness.':
    '<strong>u</strong>: yavaş bir negatif geri bildirim terimi. En sade adıyla: yorgunluk.',
  '<strong>I</strong> — everything driving the cell: background current, synapses, noise.':
    '<strong>I</strong>: hücreyi harekete geçiren her şey: arka plan akımı, sinapslar, gürültü.',
  '<strong>0.04 v² + 5 v + 140</strong> — a curve fit, not an ion channel.':
    '<strong>0.04 v² + 5 v + 140</strong>: bir eğri uydurmasıdır, bir iyon kanalı değil.',
  '<strong>a</strong> — how fast u chases v. Small = bursting, large = fast spiking.':
    '<strong>a</strong>: u’nun v’yi ne kadar hızlı izlediği. Küçük = patlamalı, büyük = hızlı ateşleme.',
  '<strong>b</strong> — how strongly sub-threshold wobbles recruit u.':
    '<strong>b</strong>: eşik altındaki dalgalanmaların u’yu ne kadar güçlü harekete geçirdiği.',
  '<strong>c</strong> — the voltage v snaps back to after a spike.':
    '<strong>c</strong>: bir atımdan sonra v’nin geri döndüğü voltaj.',
  '<strong>d</strong> — how big a jump u takes per spike, so how much it adapts.':
    '<strong>d</strong>: u’nun her atımda ne kadar sıçradığı, yani hücrenin ne kadar uyum sağladığı.',
  'This model is <strong>phenomenological</strong>: unlike Hodgkin-Huxley it is fitted to reproduce spike patterns cheaply, so no variable in it maps onto a measured ion current.':
    'Bu model <strong>fenomenolojiktir</strong>: Hodgkin-Huxley’den farklı olarak atım örüntülerini ucuza üretecek biçimde ayarlanmıştır; bu yüzden içindeki hiçbir değişken ölçülmüş bir iyon akımına karşılık gelmez.',
  'Named cell types are just four numbers': 'Adı olan hücre türleri yalnızca dört sayıdan ibaret',
  'How it is integrated': 'Nasıl hesaplanıyor',
  'Each 1 ms tick is split into two 0.5 ms half-steps for v, with u updated once per tick — Izhikevich\'s own trick for taming the v² term. The threshold is tested after every sub-step, v is floored at −100 mV, and any non-finite value is reset to rest rather than spreading NaN.':
    'Her 1 ms’lik adım, v için iki 0,5 ms’lik yarım adıma bölünür, u ise adım başına bir kez güncellenir: Izhikevich’in v² terimini dizginlemek için kendi önerdiği yöntem. Eşik her alt adımdan sonra denetlenir, v en az −100 mV’de tutulur ve sonlu olmayan her değer NaN yaymak yerine dinlenme hâline sıfırlanır.',
  'Synaptic currents decay exponentially (5 ms excitatory, 10 ms inhibitory) and always arrive one tick late: zero delay in a recurrent network produces lockstep synchrony that is a numerical artefact, not biology.':
    'Sinaptik akımlar üstel olarak söner (uyarıcıda 5 ms, baskılayıcıda 10 ms) ve her zaman bir adım geç gelir: tekrarlayan bir ağda sıfır gecikme, biyolojiden değil hesaplamadan kaynaklanan, tıpatıp eşzamanlı ateşlemeye yol açar.',

  // ---- Metaphor tab (and the same words in Neurons mode)
  'Real circuits vs this simulation': 'Gerçek devreler ve bu simülasyon',
  'In real circuits:': 'Gerçek devrelerde:',
  'In this simulation:': 'Bu simülasyonda:',
  'Here:': 'Burada:',
  'the slider {sim}': 'kaydırıcı {sim}',
  'Not every knob is equally well grounded. The badges say which is which, and they are not decoration.':
    'Her düğme aynı ölçüde sağlam temele dayanmıyor. Hangisinin hangisi olduğunu rozetler söylüyor; süs olsun diye orada değiller.',
  'What this is not': 'Bu ne değildir',
  'The 150 neurons are a generic toy population, not any named circuit.':
    '150 nöron, adı olan herhangi bir devre değil, genel bir oyuncak topluluktur.',
  'Nothing in the raster is an amygdala, a memory, a decision or a feeling.':
    'Sinir atımı grafiğindeki hiçbir şey bir amigdala, bir anı, bir karar ya da bir duygu değildir.',
  'The 3D brain shows where the parts sit, not what a real brain is doing: its lights come from the teaching model, never from a measurement.':
    '3B beyin, bölgelerin nerede durduğunu gösterir, gerçek bir beynin ne yaptığını değil: ışıkları bir ölçümden değil, her zaman öğretim modelinden gelir.',
  'Misconceptions this project tries not to repeat ({n})': 'Bu projenin tekrarlamamaya çalıştığı yanlış kanılar ({n})',

  // ---- Glossary tab
  'Glossary ({n} terms)': 'Sözlük ({n} terim)',
  'Every term here is clickable wherever it appears in the app.': 'Buradaki her terim, uygulamada nerede geçerse geçsin tıklanabilir.',

  // ---- Scenario tab
  '<strong>No key:</strong> a keyword heuristic matches your words against the eight Pathways and a small emotion lexicon. English only; the rationale lists the words it matched.':
    '<strong>Anahtar yoksa:</strong> basit bir sözcük eşleştirme kuralı, sözcüklerini sekiz yolakla ve küçük bir duygu sözlüğüyle eşleştirir. Türkçe ve İngilizce sözcükleri tanır; gerekçe, eşleşen sözcükleri listeler.',
  '<strong>With your OpenRouter key:</strong> one request, strict JSON, 3-6 ordered steps, six 0-1 values, a hedged rationale and a confidence.':
    '<strong>OpenRouter anahtarınla:</strong> tek bir istek, katı JSON, sıralı 3-6 adım, 0 ile 1 arasında altı değer, temkinli bir gerekçe ve bir güven düzeyi.',
  '<strong>Checked:</strong> unknown region ids dropped, numbers clamped, text truncated, broken JSON recovered or rejected. Diagnostic-sounding wording gets an extra warning.':
    '<strong>Denetlenen:</strong> bilinmeyen bölge kimlikleri atılır, sayılar sınırlanır, metin kısaltılır, bozuk JSON onarılır ya da reddedilir. Tanı koyar gibi duran ifadeler ek bir uyarı alır.',
  '<strong>Not checked:</strong> whether any of it is true. Every result is labelled <em>not evidence</em>.':
    '<strong>Denetlenmeyen:</strong> bunlardan herhangi birinin doğru olup olmadığı. Her sonuç <em>kanıt değil</em> diye etiketlenir.',
  '<strong>Never runs:</strong> text about self-harm or a request to diagnose stops the mode before the key is even read.':
    '<strong>Hiç çalışmaz:</strong> kendine zarar vermeyle ilgili bir metin ya da tanı koyma isteği, anahtar okunmadan modu durdurur.',
  '<strong>What is sent:</strong> one POST to openrouter.ai with the system prompt, your sentence and the model id. Nothing else, ever.':
    '<strong>Ne gönderilir:</strong> openrouter.ai’ye sistem istemi, senin cümlen ve model kimliğiyle tek bir POST isteği. Başka hiçbir şey gönderilmez.',
};

export const I18N_TRD_NEUROMOD_UI = {
  da: {
    name: 'Dopamin',
    caution: 'Yön iyi destekleniyor, ama burada ödül ya da öğrenme döngüsü yok.',
    short: '30 nöronluk etiketli bir gruba sürekli ek akım ve grubun içinde daha güçlü uyarım.',
    real: 'VTA’dan ve substantia nigradan gelen dopamin, hedef nöronların ne kadar uyarılabilir ve ne kadar duyarlı olduğunu değiştirir; doz yanıtı ters U biçimindedir, yani daha fazlası her zaman daha iyi değildir.',
    sim: '30 uyarıcı nörondan oluşan etiketli bir gruba küçük, sürekli bir depolarizan akım ekler ve o grubun içindeki uyarıcı bağlantıları 1,3 katına kadar güçlendirir. Ödül yok, tahmin hatası yok, hiçbir türden öğrenme kuralı yok.',
  },
  ach: {
    name: 'Asetilkolin',
    caution: 'En gerçeğe yakın kaydırıcılardan biri: iki etki de belgelenmiş mekanizmalardır.',
    short: 'Hücreler daha az yorulur; uyarıcı hücreler arasındaki iç bağlantılar zayıflar.',
    real: 'Bazal ön beyinden gelen asetilkolin yavaş uyum potasyum akımlarını baskılar, böylece nöronlar sürekli girdi altında ateşlemeyi sürdürür; ayrıca tekrarlayan kortikal sinapsları dışarıdan gelen duyusal sinapslardan daha çok söndürür (Hasselmo).',
    sim: 'atım sonrası sıçrama d’yi yarıya kadar düşürür (daha az uyum) ve tekrarlayan uyarıcıdan uyarıcıya ağırlıkları %60’a kadar küçültür; arka plan itkisine dokunmaz.',
  },
  gainNE: {
    name: 'Noradrenalin',
    caution: 'Kazanç etkisi sağlam temele dayanıyor; uyarılmışlık ve keşfet/yararlan modellenmedi.',
    short: 'Her nöronun girdisindeki kazanç artar, arka plan gürültüsü azalır.',
    real: 'Locus coeruleus noradrenalini klasik olarak sinirsel kazancı artıran bir etken diye modellenir: girdi-çıktı eğrisini dikleştirir, böylece güçlü girdiler zayıflardan daha çok büyütülür ve sinyal-gürültü oranı yükselir (Servan-Schreiber, Printz ve Cohen, 1990).',
    sim: 'her nöronun net akımını 0,75-1,25 katıyla çarpar ve arka plan gürültüsünün genliğini ters yönde oynatır. Bu bir kazanç düğmesidir, bir uyarılmışlık ya da keşfet/yararlan durumu değil.',
  },
  sero: {
    name: 'Serotonin',
    caution: 'Uyarım/baskılama ayarı destekleniyor; ruh hâli, depresyon ve SSRI’lar hiç modellenmedi.',
    short: 'Uyarıcıdan baskılayıcıya ve baskılayıcıdan uyarıcıya giden bağlantılar arasındaki dengeyi kaydırır.',
    real: 'Serotonin kortikal devrelerin uyarım/baskılama dengesini birkaç reseptör alt türü üzerinden ince ayarlar; net yönleri bağlama göre değişir: 5-HT1A hiperpolarize etmeye eğilimlidir, 5-HT2A bazı ara nöronları uyarabilir.',
    sim: 'uyarıcıdan baskılayıcıya ve baskılayıcıdan uyarıcıya ağırlıkları başlangıç değeri çevresinde zıt yönlere iter. Ruh hâli, iyi oluş ve SSRI farmakolojisi burada hiç modellenmedi.',
  },
  gaba: {
    name: 'GABA tonusu',
    caution: 'Biyolojiye en doğrudan karşılık gelen kaydırıcı: biyolojinin adını koyduğu niceliği oynatır.',
    short: 'Her baskılayıcı sinaptik ağırlığı çarpar; biyolojiye en doğrudan karşılık gelen düğme.',
    real: 'GABA-A reseptörü baskılaması, ara nöronların (kortikal nöronların kabaca %20-30’u) hedeflerine gerçekte yaptığı şeydir; gücünü değiştirmek bir ağı düzensiz ateşleme, bastırılma ve salınım arasında kaydırır.',
    sim: 'her baskılayıcı sinaptik ağırlığı kaydırıcının değeriyle çarpar. Bu, buradaki kaydırıcılar arasında biyolojiye en doğrudan karşılık gelenidir: simüle edilen parametre, biyolojinin adını koyduğu niceliğin ta kendisidir.',
  },
  cortisol: {
    name: 'Kortizol / stres',
    caution: 'Buradaki kaydırıcılar arasında en zayıf eşleme: yalnızca örnek amaçlı, bir stres modeli değil.',
    short: 'Daha fazla arka plan gürültüsü; etiketli iki grup zıt yönlere itilir.',
    real: 'Glukokortikoid etkileri iki evrelidir (önce hızlı, genomik olmayan, sonra yavaş, genomik) ve bölgeye özgüdür: bazolateral amigdala nöronları daha uyarılabilir hâle gelebilirken hipokampal devreler farklı biçimde ve farklı zaman ölçeklerinde yanıt verir.',
    sim: 'arka plan gürültüsünü artırır ve etiketli iki alt grubu zıt yönlere iter. Bu bir stres modeli değil, “stres devreleri farklı biçimlerde yeniden ağırlıklandırır” fikrine bir göndermedir; onu buradaki gerçeğe en uzak kaydırıcı olarak gör.',
  },
};

export const I18N_TRD_NEURO_CONFIDENCE = {
  'Dopamine (DA)':
    'Tek hücre ve devre düzeyindeki uyarılabilirlik etkisinin yönü, hesaplamalı modelleme literatüründe iyi destekleniyor (Durstewitz ve Seamans’ın PFC modelleri). Tek bir genel kaydırıcıya indirgemek, reseptör alt türünü (D1 ve D2) ve doz yanıtının doğrusal olmayışını (ters U) dışarıda bırakmak ve özellikle hiçbir ödül-öğrenme döngüsünün olmaması birer basitleştirmedir; bir öğrenci bu simülasyonun pekiştirmeli öğrenme yaptığını sanmasın diye bunlar açıkça belirtilmelidir.',
  'Acetylcholine (ACh)':
    'Hem uyumu azaltma etkisi hem de tekrarlayan sinapsları dışarıdan gelenlere göre daha çok bastırma etkisi mekanizma olarak iyi destekleniyor; bu tasarımdaki fizyolojiye en sadık kaydırıcılardan biri ve adı konmuş, kaynak gösterilebilir birincil literatüre dayanıyor (Hasselmo; ERG K+ akımı çalışmaları).',
  'Noradrenaline / Norepinephrine (NE)':
    'Temel kazanç/sinyal-gürültü mekanizması için iyi destekleniyor: bu, klasik, sık alıntılanan, bu amaçla kurulmuş bir hesaplamalı sonuç ve belki de elimizdeki en sağlam temelli nöromodülatör eşlemesi. Bunu “uyarılmışlık” ya da “keşfet ve yararlan” davranış durumuna bağlayan yaygın anlatı makul ama daha yorumsal bir uzantı; kaydırıcının kendi açıklaması kazanç/sinyal-gürültüyle sınırlı tutulmalı, uyarılmışlık ya da keşif anlatısı modellenmiş bir nicelik değil, örnek bir çerçeve olarak işaretlenmeli.',
  'Serotonin (5-HT)':
    '5-HT’nin kortikal devrelerde uyarım/baskılama dengesini ayarladığı iyi destekleniyor (kaynak gösterilebilir deneysel ve hesaplamalı literatür). Kaydırıcı için seçilen belirli yön ve özellikle yaygın “serotonin = ruh hâli/sakinlik” çağrışımı modellenmedi; aşırı iddiadan kaçınmak için bunlar bir benzetme ya da açıkça kapsam dışı olarak etiketlenmeli. Bu, buradaki kaydırıcılar arasındaki daha zayıf iki eşlemeden biri.',
  'GABA tone (overall inhibitory strength)':
    'İyi destekleniyor, doğrudan bir mekanizma, benzetme değil. Bu kaydırıcı gerçek, iyi tanımlanmış bir fizyolojik parametreye (baskılayıcı sinaptik iletkenlik) neredeyse birebir karşılık geliyor ve ağ düzeyindeki sonuçları standart, kaynak gösterilebilir hesaplamalı sinirbilimdir (Brunel, 2000, ağ durumları).',
  'Cortisol / acute stress':
    'DÜŞÜK / öğretici bir benzetme: buradaki kaydırıcılar arasında en zayıf temelli eşleme. Gerçek kortizol etkilerinin yönü, büyüklüğü ve zaman seyri, beyin bölgesine, reseptör türüne ve stresin başlamasından bu yana geçen süreye göre, tek bir anlık kaydırıcının yakalayamayacağı biçimlerde değişir (amigdala ve hipokampus literatürü zıt ve zamana bağlı etkiler gösteriyor). Arayüzdeki tüm kaydırıcılar arasında en açık “yalnızca örnek amaçlı, gerçek bir stres modeli değil” uyarısını taşımalı.',
};

export const I18N_TRD_PRESETS = {
  RS: { name: 'Düzenli ateşleme (uyarıcı kortikal)', note: 'Düzenli ateşlenir, sonra sürekli girdi altında uyum sağlar (yavaşlar).' },
  IB: { name: 'İçsel patlamalı ateşleme', note: 'Önce bir patlama, sonra tek tek atımlar.' },
  CH: { name: 'Cıvıldayan (chattering)', note: 'Tekrar eden yüksek frekanslı patlamalar.' },
  FS: { name: 'Hızlı ateşleme (baskılayıcı ara nöron)', note: 'Çok hızlı, pek uyum sağlamaz.' },
  LTS: { name: 'Düşük eşikli ateşleme', note: 'Düşük girdide patlamalar yapar; uyum sağlar.' },
  TC: { name: 'Talamokortikal', note: 'Tutma akımına bağlı olarak sürekli ateşlenir ya da geri sekme patlamaları yapar; yalnızca (a, b, c, d) değerlerine bağlı değildir.' },
};

export const I18N_TRD_PITFALLS = [
  '“Beynin %10’unu kullanırız” efsanesi yanlıştır: görüntüleme, bir gün boyunca neredeyse tüm bölgelerin etkin olduğunu gösterir; yalnızca hepsi aynı anda en yüksek düzeyde değildir.',
  '“Sol beyinli ve sağ beyinli” kişilik ayrımı gerçek değildir; lateralizasyon istatistiksel bir eğilimdir, mantık/yaratıcılık bölünmesi değil.',
  'fMRI’daki “etkinleşme”, “bu bölge X’i yapar ve yalnızca X’i yapar” demek değildir: BOLD dolaylı ve yavaştır, bölgelerin çoğu birkaç ağa hizmet eder.',
  'Amigdala “korku merkezi” diye abartılır: tehdidi ve göze çarpanlığı geniş anlamda işler, korku ise dağınık devrelere dayanır.',
  'LeDoux’nun talamustan amigdalaya giden “alt yolu” kemirgenlerde gösterilmiştir; insanlarda zamanlamadan çıkarsanır ve hâlâ açık bir sorudur.',
  'Frenoloji tarzı “bir bölge = bir yeti” anlatımından kaçın: etiketlenmiş bir bölge önemli bir merkezdir, bir yetinin tek yeri değil.',
  'Libet’in hazırlık potansiyeli özgür iradenin bir yanılsama olduğunun kanıtı değildir; neyi yansıttığı hâlâ tartışmalıdır.',
  'Bazal gangliyonların doğrudan/dolaylı yol şeması yararlı bir basitleştirmedir: yeni çalışmalar iki yol arasında örtüşme buluyor.',
  '“Yüz tanıma 170 ms sürer” gibi milisaniye rakamları laboratuvar deneylerinden grup ortalamalarıdır, evrensel sabitler değil.',
  'Anılar video kaydı değildir: yeniden kurulurlar ve her hatırlanıp yeniden depolandıklarında değişebilirler.',
  'Dopamin “zevk kimyasalı” değildir; düşük serotonin de depresyonu açıklamaya yetmez.',
  'Dil lateralizasyonu evrensel değildir: birçok solakta ve bazı sağlaklarda dil sağda ya da iki taraflıdır.',
  'Beceri öğrenme, korteks, striatum ve beyincikten oluşan dağınık bir ağı yeniden ağırlıklandırır; bir beceriyi bir alandan ötekine taşımaz.',
  '“Broca üretir, Wernicke anlar” modeli eskimiş sayılıyor: dil, birkaç lif yolunun hizmet ettiği dağınık bir ağdır (Tremblay ve Dick, 2016; Dronkers ve ark., 2007).',
  'Phineas Gage öyküsü süslenmiştir: kısa, ikinci elden tek bir rapora dayanır ve bir yüzyıl boyunca ders kitaplarında büyümüştür (Macmillan, 2000).',
  'Hipotalamustaki “tokluk ve beslenme merkezi” ikilisi tarihsel bir yorumdur; leptinin bulunmasından (1994) bu yana iştah dağınık bir ağ olarak anlatılır.',
  'Adı olan bir hazır ayar belirli bir ateşleme örüntüsünü garanti etmez: TC ayarı yalnızca hiperpolarize bir tutma düzeyinden patlama yapar; yani verilen akım da önemlidir.',
];

export const I18N_TRD_MODEL_NOTE =
  'Her tümleme alt adımı için dt = 0,5 ms; Izhikevich’in kendi önerdiği kararlılık yöntemi kullanılır: v² terimini dizginlemek için v her 1 ms’de iki kez yarım adımlarla (dt = 0,5), u ise tam 1 ms’de bir kez güncellenir (yanlış kanılar listesine bak). Varsayılan hız: 60 fps’de her animasyon karesi için 4 alt adım (= 2 ms sinirsel zaman); bu da varsayılan olarak gerçek saniye başına ~120 ms sinirsel zaman eder (biyolojik gerçek zamandan ~8 kat yavaş). Bu, 0,25x ile 8x arasında bir “hız” kaydırıcısı olarak sunulur; öğrenciler tek tek atımları görmek için yavaşlatabilir ya da yavaş olguların (uyum, patlama temposu, salınımın birikmesi) hızla gelişmesini görmek için hızlandırabilir.';
