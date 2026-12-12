// Turkish for Neurons mode (Phase 6): the four-step guide (src/modes/neurons-guide.js) and the
// stage, All controls panel, plots, status line and hypothesis card (src/modes/neurons-ui.js).
//   I18N_TR_NEURONS   keyed by the English text, merged into the dictionary by i18nDict()
// Plain words first, as in the English: "uyaran / sakinleştiren hücreler" on the guide, the science
// words "uyarıcı / baskılayıcı" in All controls. "Spike" is "atım" (the glossary's "sinir atımı").
// Only plain object literals: no top-level calls.

export const I18N_TR_NEURONS = {
  // ---- the guide (neurons-guide.js)
  'A toy network of 150 cells, not a real brain.': 'Gerçek bir beyin değil, 150 hücrelik oyuncak bir ağ.',
  'medium': 'orta',
  'Push on the cells': 'Hücrelere verilen itki',
  'Chatter from the rest of the brain': 'Beynin geri kalanından gelen uğultu',
  'less': 'az',
  'more': 'çok',
  'More: what this is': 'Ayrıntılar: bu nedir',
  'Not a specific brain area: 150 simple model cells wired at random. 120 excite the cells they connect to and 30 calm them down. Nothing is scripted, and it never thinks or remembers.':
    'Belirli bir beyin bölgesi değil: rastgele bağlanmış 150 basit model hücre. 120’si bağlandığı hücreleri uyarır, 30’u onları sakinleştirir. Hiçbir şey önceden yazılmamıştır; ağ hiçbir zaman düşünmez ya da hatırlamaz.',
  'The signal a cell sends is called a <span class="term" data-term="Action potential">spike</span>. "Push on the cells" is a steady background current into every cell, like an experimenter\'s electrode (Background drive in All controls). Excite cells get the full push, calm cells 60% of it.':
    'Bir hücrenin gönderdiği sinyale <span class="term" data-term="Action potential">sinir atımı</span> denir. “Hücrelere verilen itki”, bir deneycinin elektrodu gibi her hücreye giden sürekli bir arka plan akımıdır (Tüm kontroller’de Arka plan itkisi). Uyaran hücreler itkinin tamamını, sakinleştiren hücreler %60’ını alır.',
  'With the random chatter (Noise) at zero, the push alone has to pass about 4 before any cell fires. Pushed high, the cells fire more often and start to fire more in step.':
    'Rastgele uğultu (Gürültü) sıfırdayken, herhangi bir hücrenin ateşlenmesi için itkinin tek başına yaklaşık 4’ü geçmesi gerekir. İtki yüksekken hücreler daha sık ateşlenir ve daha çok aynı anda ateşlemeye başlar.',
  'In the plots, the spike record shows one dot per spike: rows are cells (excite cells on top), columns are time, the newest on the right. Click a row to follow that cell in the trace under "More plots", which shows the same events as a continuous voltage <em>v</em> with its recovery variable <em>u</em>. The record covers the last 3 s of model time, slowed down for watching.':
    'Grafiklerde atım kaydı her atım için bir nokta gösterir: satırlar hücrelerdir (uyaran hücreler üstte), sütunlar zamandır, en yenisi sağda. Bir satıra tıklarsan o hücreyi “Diğer grafikler” altındaki izde takip edersin; iz aynı olayları sürekli bir voltaj <em>v</em> ve onun toparlanma değişkeni <em>u</em> olarak gösterir. Kayıt, izlenebilsin diye yavaşlatılmış model zamanının son 3 sn’sini kapsar.',
  'The cells run on the two-equation <strong>Izhikevich (2003)</strong> model. Open <strong>How it works → Neuron equations</strong> for the maths in plain English.':
    'Hücreler iki denklemli <strong>Izhikevich (2003)</strong> modeliyle çalışır. Matematiğin sade bir anlatımı için <strong>Nasıl çalışır → Nöron denklemleri</strong> bölümünü aç.',
  'Lit: cell {n}, an excite cell.': 'Yanan: {n}. hücre, uyaran bir hücre.',
  'Lit: cell {n}, a calm cell.': 'Yanan: {n}. hücre, sakinleştiren bir hücre.',
  'Clear': 'Temizle',
  'Each dot is a model brain cell': 'Her nokta bir model beyin hücresi',
  'When a dot flashes, that cell just sent a signal.': 'Bir nokta parladığında o hücre az önce bir sinyal göndermiştir.',
  'Start the guide again': 'Rehberi baştan başlat',
  'Next ›': 'İleri ›',
  'Start over': 'Yeniden başla',
  'Some settings in All controls are changed.': 'Tüm kontroller’de bazı ayarlar değişmiş.',
  'Put them back': 'Geri al',
  'Only the excite cells are lit.': 'Yalnızca uyaran hücreler yanıyor.',
  'Only the calm cells are lit.': 'Yalnızca sakinleştiren hücreler yanıyor.',
  'Excite cells and calm cells': 'Uyaran ve sakinleştiren hücreler',
  '120 cells excite the cells they connect to, and 30 calm them down.':
    '120 hücre bağlandığı hücreleri uyarır, 30 hücre ise onları sakinleştirir.',
  'Show one group': 'Tek bir grubu göster',
  'Show:': 'Göster:',
  'excite cells': 'uyarıcılar',
  'calm cells': 'baskılayıcılar',
  'Show all cells': 'Tüm hücreleri göster',
  'Excite cells are <strong>excitatory</strong>: each spike makes the cells they reach a little more likely to fire. Calm cells are <strong>inhibitory</strong>: they make them less likely.':
    'Uyaran hücreler <strong>uyarıcıdır</strong>: her atımları, ulaştıkları hücrelerin ateşleme olasılığını biraz artırır. Sakinleştiren hücreler <strong>baskılayıcıdır</strong>: bu olasılığı azaltırlar.',
  '120 to 30 follows the rough 80/20 split often quoted for the cortex; the real ratio varies by region, layer and species.':
    '120’ye 30, korteks için sık söylenen kabaca 80/20 oranını izler; gerçek oran bölgeye, katmana ve türe göre değişir.',
  '<strong>Dale\'s law</strong> holds here: a cell excites every cell it reaches, or calms every one, never a mix.':
    'Burada <strong>Dale ilkesi</strong> geçerli: bir hücre ulaştığı her hücreyi ya uyarır ya da sakinleştirir, hiçbir zaman ikisini birden yapmaz.',
  'Calm cells do more than turn firing down: they also shape <em>when</em> cells fire, which helps groups of cells fire in step.':
    'Sakinleştiren hücreler ateşlemeyi azaltmaktan fazlasını yapar: hücrelerin <em>ne zaman</em> ateşlendiğini de biçimlendirir; bu da hücre gruplarının aynı anda ateşlemesine yardım eder.',
  'All controls → Cell types lets you give each group a different firing style.':
    'Tüm kontroller → Hücre türleri ile her gruba farklı bir ateşleme biçimi verebilirsin.',
  'The rest of the brain chatters too': 'Beynin geri kalanından da uğultu gelir',
  'Real cells also get a steady murmur of signals from the rest of the brain.':
    'Gerçek hücreler beynin geri kalanından da sürekli bir sinyal uğultusu alır.',
  'Try: turn both down, and the network goes quiet.': 'Dene: ikisini de azalt, ağ sessizleşir.',
  'More: what the chatter is': 'Ayrıntılar: uğultu nedir',
  'The chatter is random input, drawn fresh for every cell at every moment. It stands in for the thousands of inputs a real cell gets that this model leaves out; it is not a claim that cells are noisy by design.':
    'Uğultu, her an her hücre için yeniden üretilen rastgele bir girdidir. Gerçek bir hücrenin aldığı ama bu modelin dışarıda bıraktığı binlerce girdinin yerini tutar; hücrelerin doğası gereği gürültülü olduğu iddiası değildir.',
  'With the chatter at zero and the push low, the network falls silent: nothing is keeping it going.':
    'Uğultu sıfırda ve itki düşükken ağ susar: onu çalışır tutan hiçbir şey kalmaz.',
  'In All controls this slider is called Noise.': 'Tüm kontroller’de bu kaydırıcının adı Gürültü.',
  'The flash record': 'Parlama kaydı',
  'Each flash is also written down in the strip: one row per cell, the newest on the right.':
    'Her parlama şeride de yazılır: her hücre için bir satır, en yenisi sağda.',
  'Tap the strip to light a cell\'s dot.': 'Bir hücrenin noktasını yakmak için şeride dokun.',
  'Point at a row to light its dot.': 'Bir satırın noktasını yakmak için üzerine gel.',
  'More: how to read the record': 'Ayrıntılar: kayıt nasıl okunur',
  '1 dot = 1 spike, last 3 s (of model time, slowed down for watching). Each row is one cell: the excite cells fill the top rows (amber), the calm cells the bottom ones (blue).':
    '1 nokta = 1 atım, son 3 sn (izlenebilsin diye yavaşlatılmış model zamanı). Her satır bir hücredir: uyaran hücreler üst satırları (kehribar), sakinleştiren hücreler alt satırları (mavi) doldurur.',
  'An upright stripe means many cells fired together. With little chatter and a hard push the record turns to stripes: that is the network\'s own rhythm, not a drawing glitch.':
    'Dik bir çizgi, birçok hücrenin birlikte ateşlendiği anlamına gelir. Uğultu azken ve itki güçlüyken kayıt çizgilere döner: bu bir çizim hatası değil, ağın kendi ritmidir.',
  'All controls adds the membrane trace, the population rate and the phase portrait under "More plots"; click a row there to follow that cell.':
    'Tüm kontroller, “Diğer grafikler” altına zar izini, topluluğun ateşleme hızını ve faz portresini ekler; oradaki bir satıra tıklayarak o hücreyi takip edebilirsin.',

  // ---- All controls panel (neurons-ui.js)
  'level': 'düzey',
  'why': 'neden',
  'warming up…': 'ısınıyor…',
  'Reset network': 'Ağı sıfırla',
  'Try this': 'Bunu dene',
  'Background drive': 'Arka plan itkisi',
  'A steady push into every cell. Turn it up and they fire more.': 'Her hücreye giden sürekli bir itki. Artırırsan daha çok ateşlenirler.',
  'Noise': 'Gürültü',
  'Random input, standing in for everything this model leaves out.': 'Rastgele girdi: bu modelin dışarıda bıraktığı her şeyin yerini tutar.',
  'Speed': 'Hız',
  'Viewing speed only, not how fast real cells run.': 'Yalnızca izleme hızı; gerçek hücrelerin ne kadar hızlı çalıştığı değil.',
  'Cell types': 'Hücre türleri',
  'Excitatory (120)': 'Uyarıcı (120)',
  'Inhibitory (30)': 'Baskılayıcı (30)',
  'Dale\'s law is enforced: a cell is excitatory or inhibitory to <em>every</em> target.':
    'Dale ilkesi geçerli: bir hücre <em>her</em> hedefi için ya uyarıcıdır ya da baskılayıcı.',
  'why 80/20': 'neden 80/20',
  'The 80/20 split is a common cortex-wide approximation, not a constant — real ratios vary by region, layer and species.':
    '80/20 oranı korteksin geneli için sık kullanılan bir yaklaşıklıktır, bir sabit değil: gerçek oranlar bölgeye, katmana ve türe göre değişir.',
  'why noise': 'neden gürültü',
  'A real cortical neuron receives thousands of synaptic inputs this model does not track one by one. The noise term stands in for them — it is not a claim that neurons contain a random-number generator.':
    'Gerçek bir kortikal nöron, bu modelin tek tek izlemediği binlerce sinaptik girdi alır. Gürültü terimi onların yerini tutar; nöronların içinde bir rastgele sayı üreteci olduğu iddiası değildir.',
  'Brain chemicals': 'Beyin kimyasalları',
  'One line each. Open <em>why</em> for the real-circuit story.': 'Her biri için bir satır. Gerçek devrelerdeki hikâye için <em>neden</em> kısmını aç.',
  'Advanced': 'Gelişmiş',
  'The model\'s four raw numbers (a, b, c, d). These override the excitatory preset; ranges are clamped to keep the maths stable.':
    'Modelin dört ham sayısı (a, b, c, d). Bunlar uyarıcı hazır ayarın yerine geçer; hesaplar kararlı kalsın diye aralıklar sınırlıdır.',
  'a — recovery speed': 'a — toparlanma hızı',
  'b — sub-threshold coupling': 'b — eşik altı bağlaşım',
  'c — reset voltage': 'c — sıfırlama voltajı',
  'd — after-spike jump': 'd — atım sonrası sıçrama',
  'Use these instead of the preset': 'Hazır ayar yerine bunları kullan',
  'Resume': 'Sürdür',
  'More push, more flashes.': 'Daha çok itki, daha çok parlama.',
  'the network was reset': 'ağ sıfırlandı',
  'Network reset to rest.': 'Ağ dinlenme durumuna sıfırlandı.',
  'the cell type changed': 'hücre türü değişti',
  'a slider moved mid-measurement': 'ölçüm sürerken bir kaydırıcı oynadı',
  'the settings were put back': 'ayarlar geri alındı',
  'Settings put back to their defaults.': 'Ayarlar varsayılan değerlerine döndü.',
  'Flash record: one row per cell. Up and down arrows light a cell on the disc.':
    'Parlama kaydı: her hücre için bir satır. Yukarı ve aşağı oklar diskteki bir hücreyi yakar.',
  'Following neuron #{n} (excitatory).': '{n} numaralı nöron izleniyor (uyarıcı).',
  'Following neuron #{n} (inhibitory).': '{n} numaralı nöron izleniyor (baskılayıcı).',
  '‹ Back to the cells': '‹ Hücrelere dön',
  'Parameters touched: <span class="mono">{param}</span>': 'Değişen parametreler: <span class="mono">{param}</span>',
  'excitatory population': 'uyarıcı topluluk',
  'inhibitory population': 'baskılayıcı topluluk',
  'why this matters': 'neden önemli',
  'Same two equations, four different numbers. One recipe reproduces regular spiking, bursting, chattering, fast spiking and low-threshold spiking without changing anything else.':
    'Aynı iki denklem, dört farklı sayı. Tek bir tarif, başka hiçbir şeyi değiştirmeden düzenli ateşlemeyi, patlamalı ateşlemeyi, cıvıldamayı, hızlı ateşlemeyi ve düşük eşikli ateşlemeyi üretir.',
  'This set only bursts from a hyperpolarised hold, so turn the background drive down to see it. What a preset does depends on the current you inject too.':
    'Bu ayar yalnızca hiperpolarize bir tutma düzeyinden patlama yapar; görmek için arka plan itkisini azalt. Bir hazır ayarın ne yaptığı, verdiğin akıma da bağlıdır.',
  'How fast the recovery variable u chases v. Small a means slow recovery: bursting and adaptation.':
    'Toparlanma değişkeni u’nun v’yi ne kadar hızlı izlediği. Küçük a yavaş toparlanma demektir: patlama ve uyum.',
  'How strongly sub-threshold voltage wobbles recruit u. Larger b makes the neuron resonant.':
    'Eşik altındaki voltaj dalgalanmalarının u’yu ne kadar güçlü harekete geçirdiği. Daha büyük b, nöronu rezonanslı yapar.',
  'The voltage the neuron snaps back to right after a spike. A less negative c makes bursting easier.':
    'Nöronun bir atımdan hemen sonra geri döndüğü voltaj. Daha az negatif bir c, patlamayı kolaylaştırır.',
  'How big a jump u takes after every spike. Larger d means more spike-frequency adaptation.':
    'u’nun her atımdan sonra yaptığı sıçramanın büyüklüğü. Daha büyük d, daha çok atım sıklığı uyumu demektir.',
  'Parameter {k} = {v}': 'Parametre {k} = {v}',
  'fitted parameter': 'verilere göre ayarlanmış parametre',
  'None of these four are biophysical quantities — they are curve-fit numbers, so no term here maps onto a measured ion-channel conductance.':
    'Bu dördünün hiçbiri biyofiziksel bir nicelik değil: hepsi verilere göre ayarlanmış sayılardır, yani buradaki hiçbir terim ölçülmüş bir iyon kanalı iletkenliğine karşılık gelmez.',

  // ---- plots and legends
  'Spikes': 'Sinir atımları',
  'Membrane v, u': 'Zar v, u',
  'Rate': 'Ateşleme hızı',
  'Flash record': 'Parlama kaydı',
  '<span class="key"><i class="swatch e"></i>excite</span><span class="key"><i class="swatch i"></i>calm</span><span class="sep">·</span><span>one row per cell</span>':
    '<span class="key"><i class="swatch e"></i>uyaran</span><span class="key"><i class="swatch i"></i>sakinleştiren</span><span class="sep">·</span><span>her hücreye bir satır</span>',
  '<span class="key"><i class="swatch e"></i>excite</span><span class="key"><i class="swatch i"></i>calm</span><span class="sep">·</span><span>1 dot = 1 spike · last 3 s</span>':
    '<span class="key"><i class="swatch e"></i>uyaran</span><span class="key"><i class="swatch i"></i>sakinleştiren</span><span class="sep">·</span><span>1 nokta = 1 atım · son 3 sn</span>',
  '<span class="key"><i class="swatch e"></i>voltage</span><span class="key"><i class="swatch i"></i>recovery</span><span class="sep">·</span><span id="ns-follow">neuron #0</span>':
    '<span class="key"><i class="swatch e"></i>voltaj</span><span class="key"><i class="swatch i"></i>toparlanma</span><span class="sep">·</span><span id="ns-follow">nöron #0</span>',
  '<span class="key"><i class="swatch e"></i>excite</span><span class="key"><i class="swatch i"></i>calm</span><span class="sep">·</span><span>Hz · 10 ms bins · 0-40</span>':
    '<span class="key"><i class="swatch e"></i>uyaran</span><span class="key"><i class="swatch i"></i>sakinleştiren</span><span class="sep">·</span><span>Hz · 10 ms’lik dilimler · 0-40</span>',
  '<span class="key"><i class="swatch n"></i>dv/dt=0</span><span class="key"><i class="swatch i"></i>du/dt=0</span><span class="sep">·</span><span>amber = live (v, u)</span>':
    '<span class="key"><i class="swatch n"></i>dv/dt=0</span><span class="key"><i class="swatch i"></i>du/dt=0</span><span class="sep">·</span><span>kehribar = canlı (v, u)</span>',
  'cell #{n} (excites)': 'hücre #{n} (uyarır)',
  'cell #{n} (calms)': 'hücre #{n} (sakinleştirir)',

  // ---- status line
  'silent': 'sessiz',
  'nothing is driving it — raise the background current or noise, or lower GABA tone':
    'onu harekete geçiren hiçbir şey yok: arka plan akımını ya da gürültüyü artır veya GABA tonusunu azalt',
  'running away': 'kontrolden çıkıyor',
  'firing near the model ceiling — this is a runaway regime, not a healthy one':
    'modelin tavanına yakın ateşleme: bu sağlıklı değil, kontrolden çıkmış bir durum',
  'firing out of step': 'dağınık ateşliyor',
  'irregular firing, no global lockstep (asynchronous)': 'düzensiz ateşleme, genel bir eş zamanlılık yok (asenkron)',
  'excite cells: <span class="mono">{n}</span> spikes a second': 'uyarıcılar: saniyede <span class="mono">{n}</span> atım',
  'calm cells: <span class="mono">{n}</span> a second': 'baskılayıcılar: saniyede <span class="mono">{n}</span>',
  '{hint}. Excitatory {e} Hz, inhibitory {i} Hz.': '{hint}. Uyarıcı {e} Hz, baskılayıcı {i} Hz.',

  // ---- hypothesis card (each effect completes "… arttı; bu, …")
  'GABA tone': 'GABA tonusu',
  'raises the gain on every input (and trims the noise), so firing should rise':
    'her girdideki kazancı artırır (ve gürültüyü azaltır), yani ateşleme artmalı',
  'lowers the gain on every input, so firing should fall': 'her girdideki kazancı düşürür, yani ateşleme azalmalı',
  'scales every inhibitory synapse up, so both rates should fall': 'her baskılayıcı sinapsı güçlendirir, yani iki hız da düşmeli',
  'weakens every inhibitory synapse, so both rates should rise': 'her baskılayıcı sinapsı zayıflatır, yani iki hız da artmalı',
  'trims spike-frequency adaptation, so excitatory cells should fire a little more':
    'atım sıklığı uyumunu azaltır, yani uyarıcı hücreler biraz daha çok ateşlemeli',
  'restores adaptation, so excitatory cells should fire a little less': 'uyumu geri getirir, yani uyarıcı hücreler biraz daha az ateşlemeli',
  'adds noise on top of the drive, so firing should get higher and rougher':
    'itkinin üstüne gürültü ekler, yani ateşleme daha yüksek ve daha düzensiz olmalı',
  'takes that extra noise away, so firing should settle': 'o ek gürültüyü kaldırır, yani ateşleme yatışmalı',
  'depolarises its target subgroup, so part of the excitatory population should speed up':
    'hedef alt grubunu depolarize eder, yani uyarıcı topluluğun bir kısmı hızlanmalı',
  'stops depolarising its target subgroup': 'hedef alt grubunu depolarize etmeyi bırakır',
  'shifts the E/I set point toward driving inhibitory cells': 'uyarım/baskılama dengesini baskılayıcı hücreleri daha çok uyarma yönüne kaydırır',
  'shifts the E/I set point away from inhibitory cells': 'uyarım/baskılama dengesini baskılayıcı hücrelerden uzağa kaydırır',
  'Nothing moved far enough to predict a change.': 'Hiçbir şey bir değişiklik öngörecek kadar oynamadı.',
  '{label} went up, which {effect}.': '{label} arttı; bu, {effect}.',
  '{label} went down, which {effect}.': '{label} azaldı; bu, {effect}.',
  '{name} {sign}{pct} %': '{name} {sign}%{pct}',
  'Baseline first: {s} s of 3 s at the previous settings.': 'Önce başlangıç ölçümü: önceki ayarlarla {s} / 3 sn.',
  'Watching: {s} s of 3 s with this profile.': 'İzleniyor: bu profille {s} / 3 sn.',
  'cancelled — {reason}': 'iptal edildi: {reason}',
  'measuring…': 'ölçülüyor…',
  'Hypothesis': 'Hipotez',
  'A toy check, not confirmation': 'Oyuncak bir deneme, doğrulama değil',
  'Prediction:': 'Tahmin:',
  'Observed:': 'Gözlenen:',
  'Scenario profile': 'Senaryo profili',

  // ---- the Scenario hand-off card
  '{from} → slider {to}': '{from} → kaydırıcı {to}',
  'Profile applied from Scenario': 'Senaryo’dan gelen profil uygulandı',
  'not a measurement': 'ölçüm değil',
  'Showing all controls': 'Tüm kontroller gösteriliyor',
  'The six sliders now sit where the Scenario result put them.': 'Altı kaydırıcı şimdi Senaryo sonucunun koyduğu yerde duruyor.',
  '{n} of the six sliders now sit where the Scenario result put them. The others were left alone, because the result gave no level for them.': 'Altı kaydırıcıdan {n} tanesi şimdi Senaryo sonucunun koyduğu yerde duruyor. Diğerlerine dokunulmadı, çünkü sonuç onlar için bir düzey vermedi.',
  'what moved': 'ne değişti',
  'Nothing here knows what the scenario was. Moving knobs in a generic population does not make it stressed, focused or rewarded.':
    'Buradaki hiçbir şey senaryonun ne olduğunu bilmiyor. Genel bir toplulukta düğmeleri oynatmak onu stresli, odaklı ya da ödüllendirilmiş yapmaz.',
  'Pause or resume the cells (Space)': 'Hücreleri duraklat ya da sürdür (Boşluk)',
};
