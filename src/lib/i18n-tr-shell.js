// Turkish for the shell (Phase 6): the skeleton in src/body.html (top bar, tabs, view menu, timeline
// buttons, plots, welcome card, drawer, disclaimer), the drawer chrome and About tab (panels.js),
// Settings and its toasts (scenario.js, i18n.js), and boot (main.js). Keys are the English text,
// whitespace collapsed; values are plain everyday Turkish addressing the reader as "sen".
// Only a plain object literal: no top-level calls.
export const I18N_TR_SHELL = {
  'Brain layers': 'Beyin katmanları',
  'Surface': 'Yüzey',
  'Cutaway': 'Kesit',
  'Inner structures': 'İç yapılar',
  'View the entire outer surface': 'Beynin dış yüzeyini göster',
  'Lift the left hemisphere to see the inner surface': 'İç yüzeyi görmek için sol yarımküreyi kaldır',
  'Look through the cortex at the deeper structures': 'Korteksi saydamlaştır ve iç yapıları göster',
  'Hide interface (H)': 'Arayüzü gizle (H)',
  'Show interface': 'Arayüzü göster',
  // ---- top bar and the six tabs (body.html)
  'cognitive neuroscience, explained': 'bilişsel sinirbilim, sade bir dille',
  'Show controls': 'Kontrolleri göster',
  'Hide controls': 'Kontrolleri gizle',
  'Mode': 'Mod',
  'Pathways': 'Yolaklar',
  'Neurons': 'Nöronlar',
  'Scenario': 'Senaryo',
  'Plasticity': 'Plastisite',
  'Quiz': 'Test',
  'Watch an everyday moment, step by step': 'Gündelik bir olayı adım adım izle',
  'Click any part to see what it does': 'Bir bölgeye tıkla, ne işe yaradığını gör',
  'Watch simple model cells fire together': 'Basit model hücrelerin birlikte ateşlenişini izle',
  'Type a moment, see which parts join in': 'Bir an yaz, beyinde izle',
  'Watch practice reshape connections': 'Pratiğin bağlantıları nasıl değiştirdiğini izle',
  'Test yourself on what you have seen': 'Gördüklerinle kendini sına',
  'Watch an everyday moment, step by step (1)': 'Gündelik bir olayı adım adım izle (1)',
  'Click any part to see what it does (2)': 'Bir bölgeye tıkla, ne işe yaradığını gör (2)',
  'Watch simple model cells fire together (3)': 'Basit model hücrelerin birlikte ateşlenişini izle (3)',
  'Type a moment, see which parts join in (4)': 'Bir an yaz, beyinde izle (4)',
  'Watch practice reshape connections (5)': 'Pratiğin bağlantıları nasıl değiştirdiğini izle (5)',
  'Test yourself on what you have seen (6)': 'Gördüklerinle kendini sına (6)',
  'Settings': 'Ayarlar',
  'How it works': 'Nasıl çalışır',
  'How it works (?)': 'Nasıl çalışır (?)',

  // ---- stage, panels, Explain card (body.html)
  '3D brain': '3B beyin',
  'Controls': 'Kontroller',
  'Explain': 'Açıklama',
  'Ask': 'Sor',
  'Ask about this (needs your own AI key)': 'Bunu sor (kendi yapay zekâ anahtarın gerekir)',
  'Ask about the record on screen': 'Ekrandaki kayıt hakkında soru sor',
  'Ask about the record on screen (needs an OpenRouter key)': 'Ekrandaki kayıt hakkında soru sor (OpenRouter anahtarı gerekir)',
  'Welcome': 'Hoş geldin',
  'Drag to rotate, scroll to zoom, click a region.': 'Döndürmek için sürükle, yakınlaştırmak için kaydır, bir bölgeye tıkla.',

  // ---- camera controls
  'Zoom out': 'Uzaklaş',
  'Rotate automatically': 'Otomatik döndür',
  'Full screen': 'Tam ekran',

  // ---- view menu (body.html)
  'View: see-through, quality, reset': 'Görünüm: saydamlık, kalite, sıfırlama',
  'View options': 'Görünüm seçenekleri',
  'Slide left to make the outer layer see-through and show the deep parts': 'Dış katmanı saydamlaştırıp derindeki bölgeleri görmek için sola kaydır',
  'See-through outer layer': 'Saydam dış katman',
  'Outer layer opacity': 'Dış katmanın opaklığı',
  'Picture quality': 'Görüntü kalitesi',
  'Rendering quality': 'Görüntü kalitesi',
  'Auto': 'Otomatik',
  'High': 'Yüksek',
  'Low': 'Düşük',
  'Reset camera (R)': 'Kamerayı sıfırla (R)',
  'Reset view': 'Görünümü sıfırla',

  // ---- step controls and plots (body.html; the modes take them over when they open)
  'Previous step (←)': 'Önceki adım (←)',
  'Previous step': 'Önceki adım',
  'Play (space)': 'Oynat (boşluk)',
  'Play': 'Oynat',
  'Next step (→)': 'Sonraki adım (→)',
  'Next step': 'Sonraki adım',
  'Steps': 'Adımlar',
  'Spike raster': 'Sinir atımı grafiği',
  'More plots': 'Diğer grafikler',
  'Membrane potential v (and u)': 'Zar potansiyeli v (ve u)',
  'Population rate': 'Topluluğun ateşleme hızı',
  'Phase portrait (v, u)': 'Faz portresi (v, u)',
  'Open full glossary': 'Sözlüğün tamamını aç',

  // ---- welcome card (body.html)
  'Start here': 'Buradan başla',
  'A brain you can watch at work': 'Çalışırken izleyebileceğin bir beyin',
  'Pick one to start. You can switch any time from the bar at the top.': 'Başlamak için birini seç. İstediğin an üstteki çubuktan geçebilirsin.',
  'Watch a moment': 'Bir olayı izle',
  "Recognising a friend's face, step by step": 'Bir arkadaşının yüzünü tanımak, adım adım',
  'Watch practice change the brain': 'Pratiğin beyni nasıl değiştirdiğini izle',
  'Connections changing as you learn': 'Öğrendikçe değişen bağlantılar',
  'Just let me look around': 'Ben biraz etrafa bakayım',
  'Educational simulation, not medical software. Brain areas are simplified.': 'Eğitim amaçlı bir simülasyon, tıbbi yazılım değil. Beyin bölgeleri basitleştirilmiştir.',

  // ---- drawer, disclaimer, lost graphics (body.html)
  'Close (Esc)': 'Kapat (Esc)',
  'Close': 'Kapat',
  'Topics': 'Konular',
  'Educational simulation. Not medical software. Regions are simplified hubs, not the whole story.': 'Eğitim amaçlı bir simülasyon. Tıbbi yazılım değildir. Bölgeler basitleştirilmiş merkezlerdir, hikâyenin tamamı değil.',
  'WebGL context was lost.': 'Grafik bağlantısı (WebGL) koptu.',
  'Reload': 'Yeniden yükle',

  // ---- panels.js: the ☰ label per mode, the one-time hint, the drawer tabs and About
  'All moments': 'Tüm anlar',
  'All 28 parts': '28 bölgenin tümü',
  'All controls': 'Tüm kontroller',
  'Examples & settings': 'Örnekler ve ayarlar',
  'Details': 'Ayrıntılar',
  'Your lists and controls are here.': 'Listelerin ve kontrollerin burada.',
  'About': 'Hakkında',
  '<strong>CogniGraph</strong> is a learning tool that runs entirely in your browser. Nothing leaves your device, unless you add your own AI key (OpenRouter) in Settings. The optional reaction test in Pathways is saved only in this browser.':
    '<strong>CogniGraph</strong> tamamen tarayıcında çalışan bir öğrenme aracı. Ayarlar’a kendi yapay zekâ anahtarını (OpenRouter) eklemedikçe hiçbir şey cihazından dışarı çıkmaz. Yolaklar’daki isteğe bağlı tepki testi yalnızca bu tarayıcıda saklanır.',
  '<strong>Pathways</strong> walks through everyday moments step by step. <strong>Atlas</strong> lets you explore regions and switch them off. <strong>Neurons</strong> is a small network of model cells. <strong>Scenario</strong> turns your own sentence into a sequence. <strong>Plasticity</strong> shows how practice makes connections stronger or weaker. <strong>Quiz</strong> checks what stuck.':
    '<strong>Yolaklar</strong> gündelik anları adım adım anlatır. <strong>Atlas</strong>’ta bölgeleri keşfedip kapatabilirsin. <strong>Nöronlar</strong>, model hücrelerden oluşan küçük bir ağdır. <strong>Senaryo</strong> kendi cümleni adım adım bir diziye çevirir. <strong>Plastisite</strong>, pratiğin bağlantıları nasıl güçlendirip zayıflattığını gösterir. <strong>Test</strong> aklında ne kaldığını yoklar.',
  'Every region is a simplified hub and every time is an average. The other tabs say what is real physiology and what is a metaphor.':
    'Her bölge basitleştirilmiş bir merkez, her süre bir ortalamadır. Diğer sekmeler neyin gerçek fizyoloji, neyin benzetme olduğunu anlatır.',
  'Show the start screen again': 'Başlangıç ekranını yeniden göster',

  // ---- the other drawer tab names (howitworks.js, atlas.js, plasticity.js; their text comes later)
  'Timing model': 'Zamanlama modeli',
  'Neuron equations': 'Nöron denklemleri',
  'Metaphor vs physiology': 'Benzetme ve fizyoloji',
  'Scenario & LLM': 'Senaryo ve yapay zekâ',
  'Glossary': 'Sözlük',
  'Rendering': 'Görselleştirme',

  // ---- Settings (i18n.js picker, scenario.js)
  'The page reloads in the language you choose. An open step or story starts again.': 'Sayfa, seçtiğin dilde yeniden yüklenir. Açık bir adım ya da hikâye baştan başlar.',
  'Your browser blocked saving the choice.': 'Tarayıcın seçimi kaydetmeye izin vermedi.',
  'Language: English': 'Dil: Türkçe',
  'AI connection <span class="muted">(optional)</span>': 'Yapay zekâ bağlantısı <span class="muted">(isteğe bağlı)</span>',
  'CogniGraph works without AI. With your own OpenRouter key, Scenario and Plasticity write a fresh sequence for whatever you type, and Ask can answer questions about what is on screen.':
    'CogniGraph yapay zekâ olmadan da çalışır. Kendi OpenRouter anahtarınla Senaryo ve Plastisite, ne yazarsan ona özel yeni bir dizi yazar; Sor düğmesi de ekrandakilerle ilgili sorularını yanıtlayabilir.',
  'OpenRouter key': 'OpenRouter anahtarı',
  '{mask} — type a new key to replace it': '{mask} — değiştirmek için yeni bir anahtar yaz',
  'Save key': 'Anahtarı kaydet',
  'Clear key': 'Anahtarı sil',
  'AI on · {mask}': 'Yapay zekâ açık · {mask}',
  'AI off: no key stored.': 'Yapay zekâ kapalı: kayıtlı anahtar yok.',
  'Stored only in this browser (<code>cg.openrouter.key</code>). CogniGraph has no server.':
    'Yalnızca bu tarayıcıda saklanır (<code>cg.openrouter.key</code>). CogniGraph’ın sunucusu yok.',
  'Sent only to openrouter.ai, once per Run or question.': 'Yalnızca openrouter.ai’ye gider: her çalıştırmada ya da her soruda bir kez.',
  'Shared computer? Clear it when you are done.': 'Ortak bir bilgisayar mı? İşin bitince anahtarı sil.',
  'Model': 'Model',
  'Model id': 'Model kimliği',
  '{model} (stored)': '{model} (kayıtlı)',
  'GPT-4o and GPT-4.1 selections, including the dated GPT-4o versions, are replaced with GPT-6 Luna ahead of their OpenRouter retirement on 14 January 2027. Other model choices are kept.':
    'GPT-4o ve GPT-4.1 seçimleri (tarihli GPT-4o sürümleri dahil), OpenRouter bu modelleri 14 Ocak 2027’de kaldırmadan önce GPT-6 Luna ile değiştirilir. Diğer model seçimlerin olduğu gibi kalır.',
  'GPT-6 Luna — cheap, fast (default)': 'GPT-6 Luna — ucuz, hızlı (varsayılan)',
  'Claude Haiku 4.5 — careful prose': 'Claude Haiku 4.5 — özenli anlatım',
  'Gemini 2.5 Flash — fast, long context': 'Gemini 2.5 Flash — hızlı, uzun bağlam',
  'Llama 3.3 70B — open weights': 'Llama 3.3 70B — açık ağırlıklı',
  'Display': 'Görünüm',
  'Rendering quality, the see-through cortex and Reset view live behind the eye button in the corner of the screen.':
    'Görüntü kalitesi, saydam dış katman (korteks) ve Görünümü sıfırla, ekranın köşesindeki göz düğmesinde.',
  'Your data': 'Verilerin',
  'Quiz progress and your Stroop timing are stored in this browser only. Nothing is uploaded.':
    'Test ilerlemen ve Stroop sürelerin yalnızca bu tarayıcıda saklanır. Hiçbir şey yüklenmez.',
  'Show intro again': 'Başlangıç ekranını yeniden göster',
  'Paste a key first, or press Clear key.': 'Önce bir anahtar yapıştır ya da Anahtarı sil’e bas.',
  'Key saved in this browser only.': 'Anahtar yalnızca bu tarayıcıya kaydedildi.',
  'This browser refused to store the key.': 'Bu tarayıcı anahtarı saklamayı reddetti.',
  'Key cleared from this browser.': 'Anahtar bu tarayıcıdan silindi.',
  'Model set to {model}.': 'Model {model} olarak ayarlandı.',

  // ---- boot (main.js)
  'Could not start': 'Başlatılamadı',
};
