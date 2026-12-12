// The order is shared by the card, search and keyboard controls. Angles are
// azimuth from anterior towards the subject's left, then elevation in degrees.
export const tourRegions = [
  ['m1', 'Motor korteks', 'Hareket', 76, 19],
  ['broca', 'Broca alanı', 'Konuşma', 59, 4],
  ['v1', 'Görme korteksi', 'Görme', 169, -6],
  ['hippocampus', 'Hipokampus', 'Bellek', 110, 17],
  ['cerebellum', 'Beyincik', 'Denge', 150, -22],
  ['s1', 'Duyu korteksi', 'Dokunma', 104, 34],
  ['ppc', 'Parietal korteks', 'Mekânsal dikkat', 128, 32],
  ['dlpfc', 'Prefrontal korteks', 'Planlama', 52, 19],
  ['vmpfc_ofc', 'Ön ve alt korteks', 'Değer biçme', 19, -43],
  ['acc', 'Singulat korteks', 'Hata izleme', -94, 8],
  ['a1', 'İşitme korteksi', 'Ses', 75, 10],
  ['wernicke', 'Wernicke alanı', 'Dil', 109, 7],
  ['v4', 'Görme alanı V4', 'Renk', 170, -69],
  ['mt_v5', 'Orta temporal alan', 'Görsel hareket', 121, -6],
  ['ffa', 'Fusiform yüz alanı', 'Yüz tanıma', 155, -70],
  ['insula', 'İnsula', 'İç duyular', 71, -4],
  ['corpus_callosum', 'Korpus kallozum', 'İletişim', -84, 24],
  ['thalamus', 'Talamus', 'Duyu aktarımı', -42, 14],
  ['hypothalamus', 'Hipotalamus', 'İç denge', 31, -27],
  ['amygdala', 'Amigdala', 'Duygular', 62, -16],
  ['striatum', 'Striatum', 'Eylem seçimi', 51, 22],
  ['globus_pallidus', 'Globus pallidus', 'Hareket denetimi', 128, -3],
  ['stn', 'Subtalamik çekirdek', 'Hareketi durdurma', 151, -12],
  ['nucleus_accumbens', 'Nükleus akumbens', 'Ödül', 24, -19],
  ['vta', 'Ventral tegmental alan', 'Öğrenme', 85, -14],
  ['substantia_nigra', 'Substantia nigra', 'Hareket sinyali', 139, -29],
  ['locus_coeruleus', 'Locus coeruleus', 'Uyanıklık', 169, 2],
  ['raphe_nuclei', 'Rafe çekirdekleri', 'Ruh hâli', 77, -5],
];

export const tourStops = ['m1', 'broca', 'v1', 'hippocampus', 'cerebellum'];

export const tourDescriptions = {
  m1: 'İşaret parmağını kaldır. Bu basit hareket için kaslarına giden komutların bir kısmı burada başlar.',
  broca: 'Bir cümleyi yüksek sesle oku. Bu bölge, sözcükleri bir araya getirip konuşmayı planlamana yardım eder.',
  v1: 'Bir harfin düz ve eğri çizgilerini ayırt ederken buradaki hücreler kenarlara ve yönlere yanıt verir.',
  hippocampus: 'Dün nerede kahve içtiğini hatırlıyor musun? Hipokampus, bir anının yerini ve zamanını birbirine bağlamana yardım eder.',
  cerebellum: 'Bir bardağa uzanırken elinin hedefi ıskalamasını önlemeye yardım eder. Hareketlerini anlık olarak düzeltir.',
  v4: 'Gün ışığı değişse bile bir elmayı kırmızı görmene yardım eder. Renk ve biçim bilgisini işler.',
  mt_v5: 'Bir bisikletin hangi yöne ve ne hızla gittiğini ayırt etmene yardım eder.',
  ffa: 'Bir yüzü tek tek ayrıntılarıyla birlikte bir bütün olarak algılamana yardım eder.',
  wernicke: 'Konuşmayı anlamaya katılan dil ağının bir parçasıdır. Sözcüklerin sesleriyle anlamları arasında bağ kurmana yardım eder.',
  s1: 'Elinde tuttuğun bir anahtarın köşelerini hissetmeni sağlar. Vücudunun farklı kısımları burada yan yana temsil edilir.',
  ppc: 'Bir nesnenin sana göre nerede olduğunu hesaplamana ve dikkatini o yöne çevirmene yardım eder.',
  dlpfc: 'Aklından bir hesap yaparken ara sonucu kısa süreliğine tutmana ve sonraki adımı planlamana yardım eder.',
  vmpfc_ofc: 'Bir seçim yaparken farklı seçeneklerin senin için ne kadar değerli olduğunu tartmana yardım eder.',
  acc: 'Birbiriyle çelişen seçenekleri ve hataları izler. Ne zaman daha çok çaba göstermen gerektiğini anlamana yardım eder.',
  a1: 'Bir piyanonun ince ve kalın notaları burada farklı hücre gruplarını harekete geçirir.',
};

export function tourLayer(id, cortical) {
  if (id === 'acc') return 'cut';
  if (id && id !== 'cerebellum' && !cortical.includes(id)) return 'deep';
  return 'surface';
}

export function tourSearch(text) {
  return text.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').trim();
}
