// Turkish for the glossary (Phase 6). I18N_TR_GLOSSARY: the popover's own words, keyed by the English
// text. I18N_TRD_GLOSSARY: the 51 terms, keyed by the English term (which stays the data-term key, the
// "seen" log key and the Learn id). `aliases` are extra Turkish forms the linker matches (suffixes are
// added by the linker itself); each is at least four letters so it cannot fire inside ordinary words.
// Only plain object literals: no top-level calls.

export const I18N_TR_GLOSSARY = {
  'No definition recorded for this term yet.': 'Bu terim için henüz bir tanım yok.',
};

export const I18N_TRD_GLOSSARY = {
  'Neuron': {
    term: 'Nöron',
    plain_definition: 'Beynin temel sinyal hücresi: elektriksel ve kimyasal sinyalleri alır, işler ve iletir.',
    aliases: [],
  },
  'Synapse': {
    term: 'Sinaps',
    plain_definition: 'Bir nöronun kimyasal bir sinyali bir sonrakine aktardığı minicik boşluk.',
    aliases: [],
  },
  'Action potential': {
    term: 'Aksiyon potansiyeli',
    plain_definition: 'Bir nöronun “mesaj gönderirken” kendi boyunca ilettiği kısa elektriksel atım (sinir atımı).',
    aliases: ['sinir atımı'],
  },
  'Neurotransmitter': {
    term: 'Nörotransmitter',
    plain_definition: 'Sinapsta salınan ve bir sonraki nöronu uyaran ya da baskılayan kimyasal haberci.',
    aliases: [],
  },
  'Dopamine': {
    term: 'Dopamin',
    plain_definition: 'Motivasyonda, ödülü tahmin etmede ve harekette merkezi rol oynayan bir nörotransmitter; yalnızca “zevk kimyasalı” değildir.',
    aliases: [],
  },
  'Serotonin': {
    term: 'Serotonin',
    plain_definition: 'Ruh hâli, uyku ve dürtü denetiminde rol oynayan bir nörotransmitter; yaygın antidepresanların (SSRI’lar) hedefidir.',
    aliases: [],
  },
  'Noradrenaline (norepinephrine)': {
    term: 'Noradrenalin (norepinefrin)',
    plain_definition: 'Uyarılmışlığı, uyanıklığı ve stres ya da “savaş ya da kaç” tepkisini yöneten bir nörotransmitter.',
    aliases: ['Noradrenalin', 'norepinefrin'],
  },
  'Excitatory vs. inhibitory signaling (glutamate & GABA)': {
    term: 'Uyarıcı ve baskılayıcı sinyaller (glutamat ve GABA)',
    plain_definition: 'Glutamat beynin başlıca “devam” sinyali, GABA ise başlıca “dur” sinyalidir. İkisi birlikte etkinliği dengeler.',
    aliases: ['glutamat'],
  },
  'Cortex vs. subcortical': {
    term: 'Korteks ve subkortikal yapılar',
    plain_definition: 'Korteks, üst düzey işlerin çoğunu yapan kıvrımlı dış katmandır; subkortikal yapılar onun altında durur ve duyguyla, bellekle, hareketle ve dürtülerle ilgilenir.',
    aliases: ['korteks', 'subkortikal'],
  },
  'Gyrus & sulcus': {
    term: 'Girus ve oluk (sulkus)',
    plain_definition: 'Girus, beyin yüzeyindeki kabarık bir kıvrımdır; oluk (sulkus) ise kıvrımlar arasındaki yarıktır. İkisi sayesinde çok fazla korteks küçük bir kafatasına sığar.',
    aliases: ['girus', 'sulkus'],
  },
  'Gray matter vs. white matter': {
    term: 'Gri madde ve beyaz madde',
    plain_definition: 'Gri madde çoğunlukla hücre gövdelerinden oluşur, işleme orada olur; beyaz madde ise bölgeler arasındaki yalıtılmış kablolamadır.',
    aliases: ['gri madde', 'beyaz madde'],
  },
  'Myelin': {
    term: 'Miyelin',
    plain_definition: 'Aksonların çevresini saran ve elektriksel sinyallerin iletimini hızlandıran yağlı, yalıtkan kılıf.',
    aliases: [],
  },
  'Hemispheric lateralization': {
    term: 'Yarımküre lateralizasyonu',
    plain_definition: 'Bazı işlevler bir yarımküreye ötekinden daha çok dayanır (dil genellikle sol taraftadır). Bu kesin bir bölünme değil, bir derece meselesidir.',
    aliases: ['lateralizasyon'],
  },
  'Homunculus': {
    term: 'Homunkulus',
    plain_definition: 'Motor ve somatosensoriyel korteksteki çarpık beden haritası: dudaklar ve eller gibi hassas bölgeler çok daha fazla kortikal alan kaplar.',
    aliases: [],
  },
  'Retinotopic map': {
    term: 'Retinotopik harita',
    plain_definition: 'Görme korteksindeki bir düzen: görme alanında yan yana olan noktaları kortekste yan yana olan nöronlar işler.',
    aliases: ['retinotopik'],
  },
  'Tonotopic map': {
    term: 'Tonotopik harita',
    plain_definition: 'İşitme korteksindeki bir düzen: farklı ses frekansları korteksin farklı yerlerine yerleşir.',
    aliases: ['tonotopik'],
  },
  'Receptive field': {
    term: 'Alıcı alan',
    plain_definition: 'Belirli bir nöronu yanıt vermeye iten özel uyaran (örneğin görme alanındaki bir parça ya da bir ses frekansı).',
    aliases: [],
  },
  'Neuroplasticity': {
    term: 'Nöroplastisite',
    plain_definition: 'Beynin deneyime yanıt olarak bağlantıları güçlendirip zayıflatarak kendini yeniden düzenleme yeteneği.',
    aliases: [],
  },
  'Long-term potentiation (LTP)': {
    term: 'Uzun süreli güçlenme (LTP)',
    plain_definition: 'İki nöron tekrar tekrar birlikte etkin olduktan sonra aralarındaki bağın kalıcı olarak güçlenmesi. Anıların nasıl depolandığına dair önde gelen hücresel modellerden biridir.',
    aliases: ['Uzun süreli güçlenme'],
  },
  'Reward prediction error': {
    term: 'Ödül tahmin hatası',
    plain_definition: 'Beklenen ödülle gerçek ödül arasındaki fark; dopamin patlamalarıyla (beklenenden iyi) ya da düşüşleriyle (daha kötü) bildirilir. Pekiştirmeli öğrenmenin itici gücüdür.',
    aliases: [],
  },
  'Working memory': {
    term: 'Çalışma belleği',
    plain_definition: 'Az miktarda bilgiyi, sen onu kullanırken birkaç saniye tutan ve üzerinde işlem yapan zihinsel “karalama defteri”.',
    aliases: [],
  },
  'Executive function': {
    term: 'Yürütücü işlev',
    plain_definition: 'Planlama, ketleme, esneklik ve amaca yönelik denetim için genel bir terim; büyük ölçüde prefrontal korteks tarafından desteklenir.',
    aliases: ['Yürütücü işlevler'],
  },
  'Declarative memory': {
    term: 'Bildirimsel bellek',
    plain_definition: 'Bilinçli olarak hatırlanıp söylenebilen olgulara ve olaylara dair bellek (“Şunu hatırlıyorum: …”).',
    aliases: [],
  },
  'Procedural memory': {
    term: 'Prosedürel bellek',
    plain_definition: 'Büyük ölçüde bilinçli hatırlama olmadan işleyen beceri ve alışkanlık belleği (örneğin bisiklete binmek).',
    aliases: [],
  },
  'Systems consolidation': {
    term: 'Sistem pekiştirmesi',
    plain_definition: 'Bir anının hipokampusa dayanmaktan neokortekste depolanmaya doğru yavaşça kayması; özellikle uykuda olduğu düşünülüyor.',
    aliases: [],
  },
  'Double dissociation': {
    term: 'Çifte ayrışma',
    plain_definition: 'A bölgesindeki hasar 1. görevi bozar ama 2. görevi bozmaz, B bölgesindeki hasar ise tersini yapar. İki işlevin birbirinden ayrılabildiğine dair güçlü bir kanıttır.',
    aliases: [],
  },
  'Lesion study': {
    term: 'Lezyon çalışması',
    plain_definition: 'Bir beyin bölgesinin işlevini, o bölge (yaralanma, inme, ameliyat ya da hastalıkla) hasar gördüğünde hangi yeteneğin kaybolduğuna bakarak çıkaran araştırma.',
    aliases: [],
  },
  'EEG (electroencephalography)': {
    term: 'EEG (elektroensefalografi)',
    plain_definition: 'Kafa derisindeki elektrotlardan beynin elektriksel etkinliğini kaydeder. Zamanlaması mükemmeldir (milisaniye), uzamsal ayrıntısı kabadır.',
    aliases: ['elektroensefalografi'],
  },
  'ERP (event-related potential)': {
    term: 'ERP (olaya ilişkin potansiyel)',
    plain_definition: 'Belirli bir olaya (örneğin bir yüz görmeye) zamanlaması bu olaya bağlı küçük bir EEG voltaj örüntüsü; birçok denemenin ortalaması alınarak çıkarılır.',
    aliases: ['olaya ilişkin potansiyel'],
  },
  'fMRI / BOLD signal': {
    term: 'fMRI / BOLD sinyali',
    plain_definition: 'İşlevsel MR (fMRI), etkinliği kandaki oksijen değişimlerinden çıkarır. Uzamsal ayrıntısı çok iyidir, ama gerçek ateşlemenin birkaç saniye gerisinden gelir.',
    aliases: ['fMRI', 'BOLD sinyali'],
  },
  'MEG (magnetoencephalography)': {
    term: 'MEG (manyetoensefalografi)',
    plain_definition: 'Beyin etkinliğinin ürettiği minicik manyetik alanları kaydeder. EEG gibi milisaniye zamanlaması vardır, kaynağın yerini biraz daha iyi belirler.',
    aliases: ['manyetoensefalografi'],
  },
  'N170': {
    term: 'N170',
    plain_definition: 'Bir yüz gördükten yaklaşık 130-200 ms sonra görülen, hızlı yapısal yüz işlemeye bağlı negatif bir ERP dalgası (çukuru). fMRI-EEG, fusiform girusu/FFA’yı başlıca katkıda bulunan bölge olarak gösterir, ama tek kaynak olarak değil; oksipital yüz alanı ve üst temporal oluk da işin içindedir.',
    aliases: [],
  },
  'N400': {
    term: 'N400',
    plain_definition: 'Bir sözcük cümlenin anlamına uymadığında yaklaşık 400 ms’de tepe yapan negatif bir ERP dalgası.',
    aliases: [],
  },
  'P300': {
    term: 'P300',
    plain_definition: 'Önemli ya da kararla ilgili bir olayı fark etmeye bağlı, yaklaşık 300-500 ms’de görülen pozitif bir ERP beyin dalgası tepesi.',
    aliases: [],
  },
  'N2pc': {
    term: 'N2pc',
    plain_definition: 'Görsel dikkatin görme alanının bir yanındaki bir hedefe kaydığını gösteren bir ERP işareti (~200-250 ms).',
    aliases: [],
  },
  'Readiness potential (Bereitschaftspotential)': {
    term: 'Hazırlık potansiyeli (Bereitschaftspotential)',
    plain_definition: 'İstemli bir hareketten yüzlerce milisaniye önce başlayan, beyin etkinliğindeki yavaş bir birikim. Özgür irade tartışmalarında Benjamin Libet’in çalışmalarıyla ünlenmiştir.',
    aliases: ['Hazırlık potansiyeli'],
  },
  'Sharp-wave ripple': {
    term: 'Keskin dalga dalgacığı',
    plain_definition: 'Dinlenme ya da uyku sırasında hipokampustaki kısa, hızlı bir etkinlik patlaması; yakın zamandaki deneyimleri “yeniden oynatarak” uzun süreli bellekte pekiştirmeye yardım ettiği düşünülüyor.',
    aliases: ['keskin dalga dalgacıkları'],
  },
  'Sleep spindle': {
    term: 'Uyku iğciği',
    plain_definition: 'NREM uykusunda talamusun ürettiği, 12-15 Hz’lik kısa bir beyin dalgası patlaması; bellek pekişmesiyle ilişkilidir.',
    aliases: ['uyku iğcikleri'],
  },
  'NREM vs. REM sleep': {
    term: 'NREM ve REM uykusu',
    plain_definition: 'NREM, bellekte yeniden oynatmayla ilişkili derin yavaş dalga uykusunu içerir. REM ise rüyaların bol olduğu, beyin etkinliğinin uyanıklığa benzediği evredir.',
    aliases: ['NREM uykusu', 'REM uykusu'],
  },
  'HPA axis (stress axis)': {
    term: 'HPA ekseni (stres ekseni)',
    plain_definition: 'Tehdide yanıt olarak kortizol gibi stres hormonlarını salan hipotalamus-hipofiz-böbreküstü zinciri.',
    aliases: ['HPA ekseni', 'stres ekseni'],
  },
  'Long-term depression (LTD)': {
    term: 'Uzun süreli zayıflama (LTD)',
    plain_definition: 'Bir sinapsın, genellikle zayıf ya da zamanlaması kötü kullanımdan sonra kalıcı olarak zayıflaması. İşe yaramayan bağlantıları budar.',
    aliases: ['Uzun süreli zayıflama'],
  },
  'Hebbian learning': {
    term: 'Hebb öğrenmesi',
    plain_definition: '“Birlikte ateşlenen hücreler birbirine bağlanır”: gönderen hücre alan hücrenin ateşlenmesine yardım ettiğinde aralarındaki bağlantı güçlenir.',
    aliases: ['Hebb kuralı'],
  },
  'Synaptic weight': {
    term: 'Sinaptik ağırlık',
    plain_definition: 'Bir nöronun (ya da bir yolun) bir sonrakini ne kadar güçlü etkilediğini gösteren tek bir sayı. Bu uygulamada yaklaşık 0 ile 1 arasında değişir.',
    aliases: [],
  },
  'Dendritic spine': {
    term: 'Dendritik diken',
    plain_definition: 'Dendrit üzerinde, uyarıcı sinapsların çoğunun bulunduğu minicik bir çıkıntı. Bir sinaps güçlendiğinde dikenler büyür ve reseptör kazanır.',
    aliases: ['dendritik dikenler'],
  },
  'Synaptic vesicle': {
    term: 'Sinaptik kesecik',
    plain_definition: 'Gönderen uçta nörotransmitterle dolu küçük bir kabarcık; bir atım geldiğinde boşluğa salınır.',
    aliases: ['sinaptik kesecikler'],
  },
  'Synaptic cleft': {
    term: 'Sinaptik aralık',
    plain_definition: 'Gönderen uç ile alan hücre arasında, nörotransmitterin geçmesi gereken yaklaşık 20 nanometrelik boşluk.',
    aliases: [],
  },
  'AMPA receptor': {
    term: 'AMPA reseptörü',
    plain_definition: 'Alan hücrede hızlı bir kanal açan bir glutamat reseptörü. Bunlardan daha fazlasını eklemek sinapsı güçlendirir.',
    aliases: ['AMPA reseptörleri'],
  },
  'NMDA receptor': {
    term: 'NMDA reseptörü',
    plain_definition: 'Yalnızca alan hücre zaten etkinken açılıp içeri kalsiyum alan bir glutamat reseptörü: öğrenme için bir eşzamanlılık (çakışma) algılayıcısı.',
    aliases: ['NMDA reseptörleri'],
  },
  'Three-factor learning rule': {
    term: 'Üç etkenli öğrenme kuralı',
    plain_definition: 'Değişikliğin kalıcı olması için sinaps öncesi ve sonrası etkinliğe ek olarak kısa süre sonra gelen üçüncü bir sinyale (örneğin dopamin sinyaline) ihtiyaç duyan öğrenme.',
    aliases: [],
  },
  'Error-driven learning': {
    term: 'Hataya dayalı öğrenme',
    plain_definition: 'Bir hata sinyalinin (örneğin beyincikteki tırmanıcı liflerden gelen) hataya yol açan bağlantıları ayarladığı öğrenme.',
    aliases: [],
  },
  'Memory replay': {
    term: 'Bellekte yeniden oynatma',
    plain_definition: 'Hipokampusun uykuda ya da dinlenirken yakın zamandaki deneyimleri yeniden çalıştırması; bu, korteksin onları yavaş yavaş depolamasına yardım eder.',
    aliases: [],
  },
};
