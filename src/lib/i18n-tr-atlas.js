// Turkish for Atlas (Phase 6): the mode's own words, keyed by the English text. Region names, plain
// names, groups and connection labels live in i18n-tr-regions.js (data tables, by id).
// Only plain object literals: no top-level calls.

export const I18N_TR_ATLAS = {
  // ---- list group headings
  'Frontal lobe': 'Frontal lob',
  'Parietal lobe': 'Parietal lob',
  'Temporal lobe': 'Temporal lob',
  'Occipital lobe': 'Oksipital lob',
  'Subcortical & limbic': 'Subkortikal ve limbik',
  'Basal ganglia': 'Bazal gangliyonlar',
  'Brainstem & cerebellum': 'Beyin sapı ve beyincik',
  'White matter': 'Beyaz madde',
  'Other': 'Diğer',

  // ---- list and search
  'off': 'kapalı',
  'No region matches that.': 'Bununla eşleşen bir bölge yok.',
  'Search, e.g. memory, faces, movement': 'Ara: örneğin hafıza, yüz, hareket',
  'Search regions': 'Bölgelerde ara',

  // ---- the region card
  'Location': 'Konum',
  'No lesion description available.': 'Hasar için bir açıklama yok.',
  'Drawing note: {note}': 'Çizim notu: {note}',
  'V4 has no border of its own in the atlas, so it is shown as an approximate patch (the whole fusiform gyrus at the back of the brain).':
    'Atlasta V4’ün kendine ait bir sınırı yok; bu yüzden yaklaşık bir alan olarak gösteriliyor (beynin arkasındaki fusiform girusun tamamı).',
  'MT/V5 has no border of its own in the atlas, so it is shown as an approximate round patch at its usual position.':
    'Atlasta MT/V5’in kendine ait bir sınırı yok; bu yüzden olağan yerinde yaklaşık, yuvarlak bir alan olarak gösteriliyor.',
  'The face area has no border of its own in the atlas, so it is shown as an approximate round patch at its usual position.':
    'Atlasta yüz alanının kendine ait bir sınırı yok; bu yüzden olağan yerinde yaklaşık, yuvarlak bir alan olarak gösteriliyor.',
  'The locus coeruleus is a thin strip, about as long as a fingernail but only a couple of millimetres wide, and neither atlas labels it, so it is a thickened marker placed by hand in the brainstem.':
    'Locus coeruleus ince bir şerittir: bir tırnak boyunda ama yalnızca birkaç milimetre genişliğindedir ve iki atlas da onu etiketlemez; bu yüzden beyin sapına elle yerleştirilmiş, kalınlaştırılmış bir işaretle gösteriliyor.',
  'Where it is: the insula is buried inside a deep fold at the side of the brain (the lateral sulcus), hidden by the lobes around it. That is why the outer layer turns see-through to show it.':
    'Nerede: insula beynin yan tarafındaki derin bir kıvrımın (lateral oluk) içine gömülüdür, çevresindeki loblar onu gizler. Dış katman onu göstermek için bu yüzden saydamlaşır.',
  'Drawing note: the insula is shown here as a small exposed patch. In a real brain it is completely buried inside the lateral sulcus, hidden by the frontal, parietal and temporal opercula.':
    'Çizim notu: insula burada açıkta küçük bir alan olarak gösteriliyor. Gerçek bir beyinde tamamen lateral oluğun içine gömülüdür; frontal, parietal ve temporal operkulumlar onu gizler.',

  // ---- the opening card
  'Explore the brain': 'Beyni keşfet',
  'Each colour marks a part. Tap one to see what it helps with.': 'Her renk bir bölgeyi gösterir. Neye yardım ettiğini görmek için birine dokun.',
  'Drag to turn it<span class="only-wide">, scroll to zoom</span>': 'Döndürmek için sürükle<span class="only-wide">, yakınlaştırmak için kaydır</span>',
  'See all {n} parts': '{n} bölgenin hepsini gör',
  'More: about this model': 'Ayrıntılar: bu model hakkında',
  'Twenty-eight regions: thirteen patches painted onto the outer layer (cortex), fifteen deeper structures modelled as their own shapes underneath. The eye button in the corner makes the outer layer see-through.':
    'Yirmi sekiz bölge: on üçü dış katmanın (korteks) üzerine boyanmış alanlar, on beşi altta kendi biçimleriyle modellenmiş derin yapılar. Köşedeki göz düğmesi dış katmanı saydamlaştırır.',
  'The shape comes from open brain atlases: 3D maps that scientists made from scans of real human brains. The coloured areas are simplified teaching regions, not exact borders. Three of them (V4, MT/V5 and the face area) are approximate patches, and the locus coeruleus is a thickened marker placed by hand, because the real one is too thin to see at this size. The colours are chosen so the parts stay easy to tell apart, not because brains look like that.':
    'Biçim açık beyin atlaslarından geliyor: bilim insanlarının gerçek insan beyinlerinin taramalarından yaptığı 3B haritalar. Renkli alanlar kesin sınırlar değil, öğretmek için basitleştirilmiş bölgelerdir. Üçü (V4, MT/V5 ve yüz alanı) yaklaşık alanlardır; locus coeruleus ise elle yerleştirilmiş, kalınlaştırılmış bir işarettir, çünkü gerçeği bu boyutta görülemeyecek kadar incedir. Renkler beyinler öyle göründüğü için değil, bölgeler kolayca ayırt edilsin diye seçildi.',
  'This is the simple fallback brain, drawn by code: parts sit in roughly the right places, but nothing was measured from a real brain. Colours are chosen so the structures stay distinguishable, not because brains look like that.':
    'Bu, kodla çizilmiş basit yedek beyin: bölgeler kabaca doğru yerlerde duruyor, ama hiçbir şey gerçek bir beyinden ölçülmedi. Renkler beyinler öyle göründüğü için değil, yapılar ayırt edilebilsin diye seçildi.',

  // ---- switching regions off
  'Switching off is on: tap a part to see what breaks': 'Kapatma modu açık: bir bölgeye dokun, neyin bozulduğunu gör',
  'Switching off is on: click a region to see what breaks': 'Kapatma modu açık: bir bölgeye tıkla, neyin bozulduğunu gör',
  'Switching off is off': 'Kapatma modu kapalı',
  'Turn it off': 'Modu kapat',
  '{n} switched off': '{n} kapalı',
  'Switch all back on': 'Hepsini yeniden aç',
  '{name} switched back on': '{name} yeniden açıldı',
  'On': 'Açık',
  'Off': 'Kapalı',
  'Switch off regions': 'Bölgeleri kapat',
  'Click a region to see what breaks (L)': 'Bir bölgeye tıkla, neyin bozulduğunu gör (L)',
  '{name} (switched off)': '{name} (kapalı)',

  // ---- the Rendering tab (atlas brain)
  '<strong>One person’s surface, approximate labels.</strong> The outer folds are estimated from the Colin27 2008 MRI template. Region labels, the cerebellum and deeper parts come from the Allen Human Reference Atlas and MASSP 2.0. The credit on the model opens the sources.':
    '<strong>Yüzey tek kişiye ait, bölge sınırları yaklaşık.</strong> Dış kıvrımlar Colin27 2008 MR şablonundan tahmin edildi. Bölge etiketleri, beyincik ve derindeki yapılar Allen Human Reference Atlas ve MASSP 2.0 verilerine dayanıyor. Kaynaklar için modelin üzerindeki bilgi satırını aç.',
  '<strong>The shape comes from real brains.</strong> The folds of the outer layer are taken from the MNI ICBM 2009b template, an average of many MRI scans. Which part is which, the cerebellum and the deep parts come from two free, open brain atlases: 3D maps that scientists made from scans of real human brains (the Allen Human Reference Atlas and MASSP 2.0). The small credit line over the brain opens to the full citation.':
    '<strong>Biçim gerçek beyinlerden geliyor.</strong> Dış katmanın kıvrımları, birçok MR taramasının ortalaması olan MNI ICBM 2009b şablonundan alındı. Hangi parçanın hangisi olduğu, beyincik ve derin bölgeler iki ücretsiz, açık beyin atlasından geliyor: bilim insanlarının gerçek insan beyinlerinin taramalarından yaptığı 3B haritalar (Allen Human Reference Atlas ve MASSP 2.0). Beynin üstündeki küçük künye satırına tıklayınca kaynakçanın tamamı açılır.',
  '<strong>Smoothed and simplified</strong> so it runs in a browser: the surfaces are smoothed and thinned out, and one half of the brain is mirrored to make the other. A real cortex has finer, deeper folds.':
    'Tarayıcıda çalışsın diye <strong>yumuşatıldı ve basitleştirildi</strong>: yüzeyler yumuşatılıp seyreltildi, beynin bir yarısı da aynalanarak öteki yarısı yapıldı. Gerçek bir korteksin kıvrımları daha ince ve daha derindir.',
  '<strong>The coloured areas are teaching regions</strong>, not exact borders: the atlas\'s many small labels are grouped into twenty-eight parts. V4, MT/V5 and the face area are approximate patches, and the locus coeruleus is a thickened marker placed by hand.':
    '<strong>Renkli alanlar öğretim bölgeleridir</strong>, kesin sınırlar değil: atlasın birçok küçük etiketi yirmi sekiz bölgede toplandı. V4, MT/V5 ve yüz alanı yaklaşık alanlardır; locus coeruleus ise elle yerleştirilmiş, kalınlaştırılmış bir işarettir.',
  '<strong>The outer layer turns see-through</strong> by itself when a deep part matters, so you can look inside. The <strong>See-through</strong> slider under the eye button does it by hand.':
    'Derindeki bir bölge önemli olduğunda <strong>dış katman kendiliğinden saydamlaşır</strong>, böylece içeri bakabilirsin. Göz düğmesinin altındaki <strong>Saydam dış katman</strong> kaydırıcısı bunu elle yapar.',
  '<strong>Things further away are dimmer and bluer</strong>, so the deep parts sit inside a head instead of on the glass. Whatever you select is drawn solid, in the mode\'s colour, with a thin outline.':
    '<strong>Uzaktaki şeyler daha soluk ve daha mavidir</strong>; böylece derin bölgeler camın üstünde değil, bir başın içinde durur. Seçtiğin her şey modun renginde, katı ve ince bir çizgiyle çevrili çizilir.',
  '<strong>The colours are invented.</strong> Real tissue is mostly pinkish grey and white, with a few darker spots. The thirteen outer patches are coloured only so you can tell them apart; the deeper parts stay a quiet grey until you choose one.':
    '<strong>Renkler bizim seçimimiz.</strong> Gerçek doku çoğunlukla pembemsi gri ve beyazdır, birkaç koyu noktası vardır. Dış katmandaki on üç alan yalnızca onları ayırt edebilesin diye renkli; derindeki bölgeler sen birini seçene kadar sakin bir gri kalır.',
  '<strong>Left out:</strong> ventricles, nerves and most of the wiring are not drawn at all.':
    '<strong>Dışarıda kalanlar:</strong> beyin boşlukları (ventriküller), sinirler ve bağlantıların çoğu hiç çizilmedi.',
  'If the brain model cannot load, the app shows a simpler brain drawn by code instead, and this tab says so.':
    'Beyin modeli yüklenemezse uygulama onun yerine kodla çizilmiş daha basit bir beyin gösterir ve bu sekme de bunu söyler.',

  // ---- the Rendering tab (procedural brain)
  '<strong>This is the simple fallback brain.</strong> The model made from real brain scans could not load (or <code>?brain=procedural</code> is in the address), so this one is used instead.':
    '<strong>Bu, basit yedek beyin.</strong> Gerçek beyin taramalarından yapılan model yüklenemedi (ya da adreste <code>?brain=procedural</code> var), bu yüzden onun yerine bu kullanılıyor.',
  '<strong>Nothing here was scanned.</strong> Every surface is drawn by code when the page opens — about 108,000 triangles of spheres, tubes and one lathe-turned stem.':
    '<strong>Buradaki hiçbir şey taranmadı.</strong> Her yüzey sayfa açılırken kodla çizilir: küreler, tüpler ve torna gibi döndürülerek yapılmış bir sapla, yaklaşık 108.000 üçgen.',
  '<strong>The folds are computer-generated</strong>, and smooth and shallow on purpose. What makes them readable is painted-in shade: grooves carry their own darkness, ridges catch a slightly warmer light.':
    '<strong>Kıvrımları bilgisayar üretti</strong>; bilerek yumuşak ve sığ tutuldu. Onları okunur kılan, boyanmış gölgedir: oluklar kendi karanlığını taşır, sırtlar biraz daha sıcak bir ışık alır.',
  '<strong>The outer surface is see-through</strong> so you can look inside it. The <strong>See-through</strong> slider under the eye button decides how see-through.':
    '<strong>Dış yüzey saydamdır</strong>, böylece içine bakabilirsin. Ne kadar saydam olacağını göz düğmesinin altındaki <strong>Saydam dış katman</strong> kaydırıcısı belirler.',
  '<strong>Simplified on purpose:</strong> positions are proportional, not measured; a real cortex folds far more; the insula is really buried inside a fold; ventricles, nerves and most wiring are not drawn at all.':
    '<strong>Bilerek basitleştirildi:</strong> konumlar ölçülmüş değil, orantılıdır; gerçek bir korteks çok daha fazla kıvrılır; insula aslında bir kıvrımın içine gömülüdür; beyin boşlukları (ventriküller), sinirler ve bağlantıların çoğu hiç çizilmedi.',

  // ==== region card, simple first (region-ui branch, spec steps 1-6 and 11): every new card string, in one
  // block so a merge stays easy. Place sentences are shared by list group, not written per region.
  'Back to whole brain': 'Tüm beyne dön',
  'Whole brain (Esc)': 'Tüm beyin (Esc)',
  'Tell me more': 'Daha fazlasını göster',
  'Show less': 'Daha az göster',
  'Cut down the middle to show the inner wall.': 'İç yüzü görünsün diye beyin ortadan ikiye kesildi.',
  'The outer layer is see-through so you can look inside.': 'Dış katman saydam, böylece içine bakabilirsin.',
  'Where': 'Nerede',
  'If it stops': 'Çalışmazsa',
  'atlas tab|Science words': 'Terimler',
  'atlas tab|How we know': 'Nereden biliyoruz',
  'Works with': 'Birlikte çalıştığı bölgeler',
  'If damaged': 'Hasar görürse',
  'Switch it off and see': 'Kapatıp gör',
  'Switch back on': 'Yeniden aç',
  'Switched off': 'Kapalı',
  'Real injuries are never this clean.': 'Gerçek yaralanmalar hiçbir zaman bu kadar temiz olmaz.',
  'Damage crosses region boundaries, cuts passing fibres, and the rest of the network reorganises over months. So read this as "what tends to break", not "what will happen".':
    'Hasar bölge sınırlarını aşar, oradan geçen lifleri keser, ağın geri kalanı da aylar içinde yeniden düzenlenir. Bu yüzden bunu “ne olacağı” olarak değil, “genellikle neyin bozulduğu” olarak oku.',
  'Simplified: real jobs are shared across many parts, and the coloured borders are approximate.':
    'Basitleştirildi: gerçekte işler birçok bölge arasında paylaşılır, renkli sınırlar da yaklaşıktır.',
  'No single famous case here. What we know comes mostly from brain scans, from people with damage or illness here, and from studies in animals.':
    'Burada tek bir ünlü vaka yok. Bildiklerimiz çoğunlukla beyin taramalarından, bu bölgesi hasar görmüş ya da hastalanmış kişilerden ve hayvan çalışmalarından geliyor.',
  'About this model': 'Bu model hakkında',
  'Ask AI about this': 'Yapay zekâya sor',
  'In the frontal lobe, at the front of the brain.': 'Beynin ön tarafında, frontal lobda.',
  'In the parietal lobe, at the top of the brain towards the back.': 'Beynin tepesinde, biraz arkada, parietal lobda.',
  'In the temporal lobe, at the side of the brain near the ear.': 'Beynin yan tarafında, kulağa yakın, temporal lobda.',
  'In the occipital lobe, at the very back of the brain.': 'Beynin en arkasında, oksipital lobda.',
  'Deep inside the brain, under the outer layer.': 'Beynin derinlerinde, dış katmanın altında.',
  'Deep inside the brain, near the middle.': 'Beynin derinlerinde, ortaya yakın.',
  'In the brainstem, the stalk that joins the brain to the spinal cord.': 'Beyin sapında; beyni omuriliğe bağlayan bölümde.',
  'Under the back of the brain.': 'Beynin arka kısmının altında.',
  'Deep in the middle, joining the left and right halves.': 'Derinde ve ortada; beynin sol ve sağ yarısını birbirine bağlar.',
  'Hidden inside a deep fold at the side of the brain.': 'Beynin yan tarafında, derin bir kıvrımın içinde saklı.',
  'Usually only on the left side.': 'Çoğu insanda yalnızca sol tarafta.',
  // the name on the brain and the deep-part focus (spec steps 7 and 9)
  'Show it again': 'Yeniden göster',
  'Show what is around it': 'Çevresindekileri göster',
  'Hide what is around it': 'Çevresindekileri gizle',
  // ==== end of the region-card block
};
