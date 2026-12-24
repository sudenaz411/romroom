import type { LibNeed, LibProc, LibSkill } from "./content";

// Üç yeni proses kütüphanesinin metinleri: beceriler, algoritmalar, modül tablosu, ticari bilgi, akış kuralları.
// run: algoritmanın bu gösterimdeki durumu. gercek = tarayıcıda hesaplanıyor; basit = aynı fikrin küçük, gerçek hesabı;
// temsili = yalnız canlandırma.
type Needs = Partial<Record<Exclude<LibNeed, "ortak">, string>>;
export type SkillInfo = { en: string; tr: string; what: string; algo: string; core: string; needs: Needs; cond?: string };
export type ExtSkill =
  | "measure" | "holes" | "inspect" | "read" | "classify"
  | "record" | "learn" | "observe" | "adapt" | "verify" | "save" | "execute"
  | "status" | "load" | "wait" | "unload";
export type ExtProc = "quality" | "learning" | "tending";

export const EXT_SKILLS: Record<ExtSkill, SkillInfo> = {
  measure: {
    en: "Measure", tr: "Ölç", what: "Parçanın dış çapını ve orta deliğini mm olarak ölçer, toleransla karşılaştırır.",
    algo: "Alt piksel kenar bulma → en küçük kareler çember oturtma → mm'ye çevirme", core: "Ölçüm kodu ortak.",
    needs: { veri: "Nominal ölçüler ve toleranslar", entegrasyon: "Kamera, ışık ve ölçek kalibrasyonu" },
  },
  holes: {
    en: "Check Features", tr: "Delikleri / öğeleri denetle", what: "Beklenen her deliğin (ya da bileşenin) yerinde olup olmadığına bakar.",
    algo: "Hough çember dönüşümü + ürün şablonuyla karşılaştırma", core: "Arama ve şablon karşılaştırma ortak.",
    needs: { veri: "Ürün şablonu: öğelerin sayısı ve yeri" },
  },
  inspect: {
    en: "Inspect", tr: "Kusur denetimi", what: "Yüzeyi normal ürün örnekleriyle karşılaştırır, alışılmadık bölgeleri kırmızıyla gösterir.",
    algo: "Yama tabanlı anomali tespiti (PatchCore fikri)", core: "Anomali tespiti altyapısı ortak.",
    needs: { veri: "Normal (varsa kusurlu) ürün görüntüleri", egitim: "Yapay zekâ modeli müşterinin ürününe uyarlanır" },
  },
  read: {
    en: "Read Text", tr: "Yazı oku", what: "Parçanın üstündeki seri numarasını okur ve biçim kuralıyla doğrular.",
    algo: "OCR: karakterlere ayırma → şablon eşleştirme → biçim kuralı", core: "Okuma motoru ortak.",
    needs: { veri: "Beklenen yazı biçimi ve doğrulama kuralı" },
  },
  classify: {
    en: "Classify", tr: "Sınıflandır", what: "Yapılmış denetimlerin sonuçlarını kurallarla birleştirir: PASS ya da FAIL.",
    algo: "Kural tabanlı sınıflandırma", core: "Kural motoru ortak.",
    needs: { veri: "Kabul ölçütleri" },
  },
  record: {
    en: "Record Demonstration", tr: "Gösterimi kaydet", what: "Operatör robotu elle yönlendirir; eklemler, uç konumu ve hedef kaydedilir.",
    algo: "Gösterimden öğrenme (LfD): gözlem ve hareket kaydı", core: "Kayıt altyapısı ortak.",
    needs: { veri: "Müşterinin görevine ait gösterimler", entegrasyon: "Elle yönlendirme modu olan robot" },
  },
  learn: {
    en: "Learn Skill", tr: "Beceriyi öğren", what: "Gösterimlerden, gözlemi harekete bağlayan bir hareket politikası çıkarır.",
    algo: "Davranış kopyalama (seçenek: Diffusion Policy)", core: "Öğrenme altyapısı ortak.",
    needs: { veri: "Göreve özgü eğitim verisi", egitim: "Her yeni görev için eğitim gerekir" },
  },
  observe: {
    en: "Observe Target", tr: "Hedefi gözle", what: "Robot bilek kamerasını sokete çevirir ve yeni bir görüntü alır.",
    algo: "Bilek kamerası çekimi + renk bölütleme", core: "Görsel geri besleme ortak.",
    needs: { entegrasyon: "Bilek kamerası ve el–göz kalibrasyonu" },
  },
  adapt: {
    en: "Adapt Motion", tr: "Hareketi uyarla", what: "Öğrenilen hareketi soketin yeni konumuna ve açısına göre yeniden üretir.",
    algo: "Öğrenilmiş politika + hedef çerçevesi + ters kinematik", core: "Uyarlama ortak; çalışma alanı sınırı müşteriye göre.",
    needs: { veri: "Hedef geometrisi ve çalışma alanı sınırları" },
  },
  verify: {
    en: "Verify", tr: "Doğrula", what: "Konnektörün tam oturduğunu derinlik ve konumdan denetler.",
    algo: "Derinlik ve konum denetimi", core: "Doğrulama ortak.",
    needs: { veri: "Kabul sınırı: derinlik ve kaçıklık" },
  },
  save: {
    en: "Save Skill", tr: "Beceriyi kaydet", what: "Öğrenilen hareketi adıyla ortak kütüphaneye ekler; başka akışlarda seçilebilir.",
    algo: "Beceri kaydı: politika, ön koşullar, sınırlar", core: "Kütüphane altyapısı ortak.", needs: {},
  },
  execute: {
    en: "Cable Insertion", tr: "Öğrenilmiş beceri", what: "Kayıtlı Cable Insertion becerisini tek adım olarak çalıştırır: gözle, uyarla, hizala, tak.",
    algo: "Öğrenilmiş politika + görsel servo + uyumlu takma", core: "Yürütme altyapısı ortak.",
    cond: "Koşullu: farklı görev ya da ekipmanda yeniden eğitim gerekebilir.",
    needs: { egitim: "Farklı konnektör ya da ekipmanda yeniden eğitim", entegrasyon: "Robot ve kontrolcü bağlantısı", veri: "Kuvvet sınırı" },
  },
  status: {
    en: "Check Machine", tr: "Makineyi denetle", what: "Tezgâhın durumunu sorar, meşgulse bekler, güvenli yükleme durumunu ve kapıyı ister.",
    algo: "PLC el sıkışması + durum makinesi", core: "Durum yönetimi ortak.",
    needs: { veri: "Makinenin durumları", entegrasyon: "PLC protokolü ve sinyal listesi" },
  },
  load: {
    en: "Load Machine", tr: "Makineye yükle", what: "Ham parçayı aynaya koyar, ayna sıkınca bırakır ve çekilir.",
    algo: "Kilitli yükleme: kapı açık → yerleştir → ayna sıktı → bırak", core: "Yükleme akışı ortak.",
    needs: { veri: "Fikstür geometrisi ve yükleme noktası", entegrasyon: "Ayna ve kapı sinyalleri" },
  },
  wait: {
    en: "Wait for Signal", tr: "Sinyali bekle", what: "Kapı kapanır, işleme başlar; robot dışarıda bitti sinyalini bekler.",
    algo: "Makine eşzamanlama: olay bekleme ve zaman aşımı", core: "Bekleme ve zaman aşımı ortak.",
    needs: { entegrasyon: "Çevrim başlat / bitti / arıza sinyalleri", veri: "Arıza kuralları" },
  },
  unload: {
    en: "Unload Machine", tr: "Makineden al", what: "Bitmiş parçayı kavrar, ayna açılınca dışarı çıkarır.",
    algo: "Kilitli boşaltma: kavra → ayna aç → çekil", core: "Boşaltma akışı ortak.",
    needs: { veri: "Bitmiş parça geometrisi", entegrasyon: "Ayna ve kapı sinyalleri" },
  },
};
export const EXT_ORDER: Record<ExtProc, ExtSkill[]> = {
  quality: ["measure", "holes", "inspect", "read", "classify"],
  learning: ["record", "learn", "observe", "adapt", "verify", "save", "execute"],
  tending: ["status", "load", "wait", "unload"],
};

// ---------- algoritmalar ----------
export type AlgoRun = "gercek" | "basit" | "temsili";
export const ALGO_RUN: Record<AlgoRun, string> = { gercek: "Gerçek hesap", basit: "Basitleştirilmiş hesap", temsili: "Benzetim" };
export type Algo = { name: string; what: string; run: AlgoRun; note?: string };
const IK: Algo = { name: "Inverse Kinematics", what: "İstenen uç konumunu eklem açılarına çevirir.", run: "gercek" };
export const ALGOS: Record<ExtProc, Record<string, Algo>> = {
  quality: {
    pattern: { name: "Geometric Pattern Matching", what: "Ürünü ve öğelerini konumu, açısı değişse de tanır.", run: "basit", note: "Çember, etiket açısı ve delik düzeni şablonla eşleşir." },
    edge: { name: "Edge Detection", what: "Parçanın sınırını ve kenarlarını bulur.", run: "gercek" },
    hough: { name: "Hough Circle Transform", what: "Yuvarlak öğeleri ve delikleri bulur.", run: "gercek" },
    patch: { name: "PatchCore Anomaly Detection", what: "Yüzeyi normal örneklerle karşılaştırıp alışılmadık bölgeleri bulur.", run: "basit", note: "Yama belleği gerçek; derin ağ öznitelikleri yerine parlaklık ortalaması ve sapması kullanılır." },
    ocr: { name: "Optical Character Recognition (OCR)", what: "Seri numarasını ve ürün yazılarını okur.", run: "basit", note: "Karakter şablonu eşleştirme; öğrenilmiş OCR modeli değil." },
    rules: { name: "Rule-Based Classification", what: "Müşterinin ölçütlerine göre PASS ya da FAIL kararı verir.", run: "gercek" },
    grasp: { name: "Grasp Planning", what: "Parçayı nereden ve hangi açıklıkla tutacağını seçer.", run: "basit" },
    ik: IK,
  },
  learning: {
    lfd: { name: "Learning from Demonstration (LfD)", what: "Beceriyi insan gösterimlerinden edinir. Genel yaklaşımın adıdır.", run: "basit", note: "Gösterimler benzetim; kayıt robotun gerçek model konumlarından alınır." },
    bc: { name: "Behavior Cloning", what: "Gözlenen durumdan gösterilen harekete giden eşlemeyi öğrenir.", run: "basit", note: "Küçük bir regresyon modeli tarayıcıda gerçekten eğitilir; derin ağ değil." },
    diffusion: { name: "Diffusion Policy", what: "Hareketi gürültüden adım adım üreten modern taklit yöntemi.", run: "temsili", note: "Behavior Cloning'in seçeneği; bu gösterimde çalışmaz." },
    pose: { name: "Pose Estimation", what: "Hedefin konumunu ve yönünü bulur.", run: "gercek" },
    servo: { name: "Visual Servoing", what: "Sürekli kamera geri beslemesiyle hareketi düzeltir.", run: "gercek" },
    ik: IK,
    force: { name: "Force / Impedance Control", what: "Takarken temasa uyum sağlar, kuvveti sınırlar.", run: "temsili", note: "Kuvvet değerleri benzetim; gerçekte kuvvet sensörü gerekir." },
  },
  tending: {
    detect: { name: "Object Detection", what: "Tepsideki ham parçaları bulur.", run: "gercek" },
    pose: { name: "Pose Estimation", what: "Parçanın konumunu ve yönünü bulur.", run: "gercek" },
    grasp: { name: "Grasp Planning", what: "Uygun kavramayı ve açıklığı hesaplar.", run: "basit" },
    motion: { name: "RRT-Connect / Collision-Free Motion Planning", what: "Engellere çarpmayan hareket yolu üretir.", run: "temsili", note: "Yol önceden seçilmiş güvenli geçiş noktalarından geçer." },
    ik: IK,
    fsm: { name: "Finite State Machine / Behavior Tree", what: "Üretim adımlarını ve koşulları yönetir.", run: "gercek" },
    replan: { name: "Feedback-Based Replanning", what: "Ortam değişince ya da adım başarısız olunca yeniden planlar.", run: "gercek" },
    plc: { name: "PLC Handshake", what: "Robot ile makine her adımı sinyalle karşılıklı onaylar.", run: "temsili", note: "Endüstriyel entegrasyon mekanizması; sinyaller benzetim." },
    sync: { name: "Machine Synchronization", what: "Robotu makine çevrimiyle eşzamanlar.", run: "temsili", note: "Endüstriyel entegrasyon mekanizması; makine benzetim." },
  },
};

// ---------- ortak yetenekler ----------
export const CAPS: { name: string; skills: LibSkill[] }[] = [
  { name: "Object Recognition", skills: ["recognize", "observe"] },
  { name: "Pose Estimation", skills: ["locate", "observe", "align", "execute"] },
  { name: "Grasp Planning", skills: ["pick", "unload"] },
  { name: "Motion Planning", skills: ["pick", "place", "sort", "load", "unload", "adapt", "execute"] },
  { name: "Inverse Kinematics", skills: ["pick", "place", "align", "insert", "sort", "load", "unload", "adapt", "execute", "record"] },
  { name: "Pick and Place", skills: ["pick", "place", "sort", "load", "unload"] },
  { name: "Visual Feedback", skills: ["recognize", "locate", "observe", "align", "measure", "holes", "inspect", "read", "execute"] },
  { name: "Process Execution", skills: ["status", "wait", "classify", "test", "sort", "learn", "save", "verify"] },
  { name: "Error Recovery", skills: ["verify", "wait", "status"] },
];

// ---------- prosesler ----------
export type Preset = { name: string; flow: LibSkill[]; as?: Partial<Record<LibSkill, string>>; note?: string };
export type ProcExt = {
  adds: string; presets: Preset[]; skills: string[];
  modules: [string, "Evet" | "Koşullu", string][]; training: string;
  sell: string; ref: { name: string; url: string }; customers: string[];
};
export type ProcInfo = {
  en: string; tr: string; short: string; team: string; what: string; flow: LibSkill[];
  needs: Record<Exclude<LibNeed, "ortak">, string[]>; acts: { key: string; label: string }[]; ext?: ProcExt;
};
const Q: LibSkill[] = ["recognize", "locate", "pick", "place"];
export const EXT_PROCS: Record<ExtProc, ProcInfo> = {
  quality: {
    en: "Quality Inspection", tr: "Akıllı kalite kontrol", short: "Quality", team: "Kalite ekibi",
    what: "Robot flanşları kameranın altına koyar; yazılım ölçer, kusur arar, seri numarasını okur ve PASS ya da FAIL kutusuna ayırır.",
    flow: [...Q, "measure", "holes", "inspect", "read", "classify", "sort"],
    needs: {
      veri: ["Dış çap 68.0 mm, orta delik 12.0 mm, tolerans", "6 delikli ürün şablonu", "Seri numarası biçimi: FL-0000"],
      egitim: ["Kusur tespiti için normal ürün görüntüleriyle uyarlama", "Ölçüm ve kurallar için eğitim gerekmez, ayar ve kalibrasyon yeter"],
      entegrasyon: ["Endüstriyel kamera ve halka ışık", "Robot, tutucu ve PLC"],
    },
    acts: [{ key: "shuffle", label: "Parçaları karıştır" }, { key: "tol", label: "Çap toleransını değiştir" }, { key: "refill", label: "Tepsiyi yeniden doldur" }],
    ext: {
      adds: "ölçüm, kusur tespiti, OCR, sınıflandırma",
      skills: ["Recognize Object", "Locate Object", "Grasp", "Move", "Place", "Inspect", "Measure", "Read Text", "Classify", "Sort"],
      presets: [
        { name: "Bütün denetimler", flow: [...Q, "measure", "holes", "inspect", "read", "classify", "sort"] },
        { name: "Metal parça üreticisi", flow: [...Q, "measure", "holes", "inspect", "sort"], as: { measure: "Measure Diameter", holes: "Check Holes", inspect: "Detect Surface Defects" } },
        { name: "Elektronik üreticisi", flow: [...Q, "holes", "read", "classify", "sort"], as: { holes: "Detect Missing Components", read: "Read Serial Number" }, note: "Akış müşterinin; hücrede örnek ürün olarak yine flanş kullanılır." },
        { name: "Ambalaj üreticisi", flow: [...Q, "read", "inspect", "sort"], as: { read: "Read Label", inspect: "Verify Packaging" }, note: "Akış müşterinin; hücrede örnek ürün olarak yine flanş kullanılır." },
      ],
      modules: [
        ["Object Localization", "Evet", "Ürün referansı ya da ayarı"], ["Pattern Matching", "Evet", "Ürün şablonları"],
        ["Dimensional Measurement", "Evet", "Beklenen ölçüler ve toleranslar"], ["Defect Detection", "Evet", "Normal ve/veya kusurlu ürün görüntüleri"],
        ["OCR", "Evet", "Yazı biçimi ve doğrulama kuralları"], ["Classification", "Evet", "Müşterinin kabul ölçütleri"], ["Robot Manipulation", "Evet", "Robot ve tutucu bağlantısı"],
      ],
      training: "Yapay zekâ ile kusur tespiti müşteriye özel eğitim ya da uyarlama isteyebilir. Klasik ölçüm ve kural tabanlı denetim genelde yalnız ayar ve kalibrasyon ister.",
      sell: "Ayarlanabilir makine görüşü ve kalite kontrol paketi.",
      ref: { name: "Cognex VisionPro / VisionPro Deep Learning", url: "https://www.cognex.com/products/machine-vision/vision-software/visionpro-software" },
      customers: ["Otomotiv", "Elektronik", "Metal işleme", "Ambalaj"],
    },
  },
  learning: {
    en: "Skill Learning", tr: "Robota beceri öğretme", short: "Learning", team: "Proses geliştirme ekibi",
    what: "Operatör kablo takmayı birkaç kez gösterir; robot beceriyi öğrenir, soket yer değiştirince hareketini uyarlar ve beceriyi kütüphaneye ekler.",
    flow: ["record", "learn", "observe", "locate", "adapt", "align", "insert", "verify", "save"],
    needs: {
      veri: ["3 gösterim, soket her birinde farklı yerde", "Çalışma alanı sınırı ve kuvvet sınırı (15 N)"],
      egitim: ["Her yeni beceri için eğitim gerekir; veri miktarı görevin zorluğuna ve değişkenliğe bağlıdır"],
      entegrasyon: ["Bilek kamerası ve el–göz kalibrasyonu", "Robot kontrolcüsü; varsa kuvvet–tork sensörü"],
    },
    acts: [{ key: "move", label: "Soketi taşı" }, { key: "nudge", label: "Hizalamadan önce soketi kaydır" }, { key: "forget", label: "Kayıtlı beceriyi sil" }],
    ext: {
      adds: "gösterim kaydı, öğrenme, hareket uyarlama, öğrenilmiş beceriyi çalıştırma",
      skills: ["Record Demonstration", "Learn Skill", "Observe Target", "Locate Target", "Adapt Motion", "Align", "Insert", "Verify", "Save Skill", "Execute Learned Skill"],
      presets: [
        { name: "Öğret ve kaydet", flow: ["record", "learn", "observe", "locate", "adapt", "align", "insert", "verify", "save"] },
        { name: "Elektronik: kablo montajı", flow: ["recognize", "locate", "pick", "execute", "verify"], as: { recognize: "Recognize Connector", pick: "Pick Connector", verify: "Verify Connection" }, note: "Kayıtlı beceriyi kullanır; önce “Öğret ve kaydet” çalışmalı." },
        { name: "Otomotiv: parça hizalama", flow: ["record", "learn", "observe", "locate", "adapt", "align", "insert", "verify", "save"], as: { record: "Record: Component Alignment", insert: "Place Component" }, note: "Aynı öğrenme altyapısı; gösterimler ve öğrenilen hareket müşteriye göre değişir. Hücrede örnek olarak konnektör kullanılır." },
        { name: "Test firması: prob konumlama", flow: ["record", "learn", "observe", "locate", "adapt", "align", "insert", "verify", "save"], as: { record: "Record: Probe Positioning", insert: "Contact Test Point" }, note: "Aynı öğrenme altyapısı; gösterimler ve öğrenilen hareket müşteriye göre değişir. Hücrede örnek olarak konnektör kullanılır." },
      ],
      modules: [
        ["Demonstration Recording", "Evet", "Müşterinin görev gösterimleri"], ["Learning Framework", "Evet", "Göreve özgü eğitim verisi"],
        ["Learned Motion Policy", "Koşullu", "Farklı görev ya da ekipmanda yeniden eğitim gerekebilir"], ["Visual Feedback", "Evet", "Kamera kalibrasyonu ve görev ayarı"],
        ["Motion Adaptation", "Evet", "Hedef geometrisi ve çalışma alanı sınırları"], ["Force Control", "Evet", "Müşteriye özel kuvvet sınırları"], ["Skill Execution", "Evet", "Robot ve kontrolcü bağlantısı"],
      ],
      training: "Yeni bir beceri öğretmek müşteriye özel eğitim ister. Gereken veri görevin zorluğuna, ortamın değişkenliğine ve seçilen yönteme bağlıdır.",
      sell: "Her hareketi elle programlamadan yeni robot becerisi oluşturma paketi.",
      ref: { name: "Micropsi Industries MIRAI", url: "https://www.micropsi-industries.com/product" },
      customers: ["Sık ürün değiştiren üreticiler", "Elektronik montaj", "Otomotiv", "Endüstriyel test"],
    },
  },
  tending: {
    en: "Machine Tending", tr: "Akıllı makine besleme", short: "Tending", team: "Talaşlı imalat ekibi",
    what: "Robot ham parçayı CNC tezgâha yükler, işlemenin bitmesini bekler, bitmiş parçayı alır. Yazılım robotu, PLC'yi ve tezgâhı eşzamanlar.",
    flow: ["recognize", "locate", "pick", "status", "load", "wait", "unload", "place"],
    needs: {
      veri: ["Ham parça Ø36 × 50 mm, bitmiş parça geometrisi", "Aynadaki yükleme noktası, tezgâhın çarpışma geometrisi", "Arıza kuralları"],
      egitim: ["Zor tanıma görevlerinde gerekebilir; eşzamanlama ve hareket planlama ayar ve entegrasyon ister"],
      entegrasyon: ["PLC protokolü ve 9 sinyal", "CNC kapısı, ayna, çevrim başlatma"],
    },
    acts: [
      { key: "shuffle", label: "Ham parçaların yerini değiştir" }, { key: "busy", label: "Tezgâh meşgul olsun" }, { key: "slip", label: "Sonraki kavrama kaçsın" },
      { key: "fault", label: "Tezgâh arıza versin" }, { key: "reset", label: "Arızayı gider" }, { key: "empty", label: "Ham tepsiyi boşalt" }, { key: "refill", label: "Ham tepsiyi doldur" }, { key: "auto", label: "Otomatik olaylar: aç / kapat" },
    ],
    ext: {
      adds: "makine eşzamanlama, yükleme, boşaltma, üretim döngüsü yönetimi",
      skills: ["Detect", "Locate", "Grasp", "Move", "Check Machine Status", "Wait for Signal", "Load Machine", "Unload Machine", "Place", "Recover", "Repeat Cycle"],
      presets: [
        { name: "CNC tezgâhı", flow: ["recognize", "locate", "pick", "status", "load", "wait", "unload", "place"], as: { recognize: "Detect", load: "Load CNC", wait: "Wait for Machining" } },
        { name: "Enjeksiyon kalıplama", flow: ["wait", "unload", "inspect", "place"], as: { wait: "Wait for Mold Open", unload: "Remove Product" }, note: "Makine parçayı kendi üretir, robot yalnız alır. Hücrede örnek makine olarak yine CNC kullanılır." },
        { name: "Pres", flow: ["recognize", "locate", "pick", "status", "load", "wait", "unload", "place"], as: { pick: "Pick Raw Part", load: "Load Press", wait: "Wait for Completion" }, note: "Aynı beceriler, farklı makine ayarı. Hücrede örnek makine olarak yine CNC kullanılır." },
      ],
      modules: [
        ["Object Recognition", "Evet", "Ürün referansı, gerekirse eğitim verisi"], ["Grasp Planning", "Evet", "Parça ve tutucu geometrisi"], ["Motion Planning", "Evet", "Makine yerleşimi ve çarpışma geometrisi"],
        ["Machine State Management", "Evet", "Makinenin durumları"], ["PLC Communication", "Evet", "Makineye özel protokol ve sinyaller"], ["Loading and Unloading", "Evet", "Fikstür geometrisi ve yükleme konumları"], ["Error Recovery", "Evet", "Müşterinin arıza kuralları"],
      ],
      training: "Zor nesne tanıma görevlerinde müşteriye özel eğitim gerekebilir. Eşzamanlama, durum yönetimi ve hareket planlama genelde ayar ve entegrasyon ister.",
      sell: "Makine eşzamanlama, robot hareketi, üretim döngüsü ve hata kurtarmayı yöneten yeniden kullanılabilir paket.",
      ref: { name: "ABB Machine Tending Software", url: "https://www.abb.com/global/en/areas/robotics/applications/machine-tending" },
      customers: ["CNC atölyeleri", "Otomotiv tedarikçileri", "Metal işleme", "Enjeksiyon kalıplama"],
    },
  },
};
export const EXT_NOTE = "Algoritmalar önerilen teknik yaklaşımlardır; anılan ticari ürünlerin iç yapısını anlatmaz ve o firmalarla bağlantı yoktur.";

// ---------- akış kuralları: her becerinin ön koşulu (need), sağladığı (give) ve bitirdiği (drop) durumlar; "!x" = x olmamalı ----------
export type Rule = { need?: string[]; give?: string[]; drop?: string[] };
const PICK: Rule = { need: ["loc", "!held"], give: ["held"], drop: ["loc"] };
const REC: Rule = { give: ["rec"], drop: ["loc"] }, LOC: Rule = { need: ["rec"], give: ["loc"] };
const CHECK: Rule = { need: ["plat"], give: ["check"] };
export const RULES: Record<ExtProc, Partial<Record<LibSkill, Rule>>> = {
  quality: {
    recognize: REC, locate: LOC, pick: { ...PICK, need: ["loc", "!held", "!plat"] }, place: { need: ["held"], give: ["plat"], drop: ["held", "check", "cls"] },
    measure: CHECK, holes: CHECK, inspect: CHECK, read: CHECK, classify: { need: ["plat", "check"], give: ["cls"] },
    sort: { need: ["plat", "check"], give: ["out"], drop: ["plat", "check", "cls"] },
  },
  learning: {
    record: { need: ["held"], give: ["demo"], drop: ["loc", "rec"] }, learn: { need: ["demo"], give: ["policy"] }, observe: { need: ["held"], give: ["rec"], drop: ["loc"] },
    recognize: REC, locate: LOC, pick: { need: ["loc", "!held"], give: ["held"] },
    adapt: { need: ["held", "policy", "loc"], give: ["near"] }, align: { need: ["near"], give: ["aligned"] },
    insert: { need: ["held", "aligned"], give: ["ins"], drop: ["held", "near", "aligned"] }, verify: { need: ["ins"], give: ["ver"] },
    save: { need: ["policy", "ver"], give: ["saved"] }, execute: { need: ["held", "saved", "loc"], give: ["ins"], drop: ["held"] },
  },
  tending: {
    recognize: REC, locate: LOC, pick: PICK, status: { need: ["!mc"], give: ["ready"] }, load: { need: ["held", "!fin", "ready"], give: ["mc"], drop: ["held", "ready"] },
    wait: { need: ["mc"], give: ["done"] }, unload: { need: ["mc", "done", "!held"], give: ["held", "fin"], drop: ["mc", "done"] },
    inspect: { need: ["held", "fin"] }, place: { need: ["held", "fin"], give: ["out"], drop: ["held", "fin"] },
  },
};
export const RULE_ERR: Record<string, string> = {
  none: "Bu hücrede bu becerinin donanımı ya da hedefi yok.",
  rec: "Önce Recognize ya da Observe: hedef henüz görülmedi.", loc: "Önce Locate: konum bilinmiyor.", held: "Elde parça yok: önce Pick (ya da Unload).", "!held": "Elde zaten parça var.",
  plat: "Parça kameranın altında değil: önce Place.", "!plat": "Kameranın altında zaten parça var: önce Sort.", check: "Önce en az bir denetim gerekir (Measure, Check Features, Inspect, Read Text).",
  demo: "Önce Record Demonstration: öğrenecek veri yok.", policy: "Önce Learn Skill: öğrenilmiş hareket yok.", near: "Önce Adapt Motion: robot sokete yaklaşmadı.",
  aligned: "Önce Align: konnektör soketle hizalı değil.", ins: "Doğrulamak için önce takma yapılmalı.", ver: "Kaydetmeden önce Verify: beceri doğrulanmadı.", saved: "Kütüphanede kayıtlı Cable Insertion becerisi yok: önce öğret ve kaydet.",
  ready: "Önce Check Machine: tezgâhın yüklemeye hazır olduğu bilinmiyor.", mc: "Makinede parça yok: önce Load Machine.", "!mc": "Makinede zaten parça var.", done: "Önce Wait for Signal: işleme bitmedi.",
  fin: "Tezgâhtan çıkmış bitmiş parça elde değil.", "!fin": "Eldeki parça zaten işlenmiş.",
  endHeld: "Akış bitince parça elde kalıyor.", endPlat: "Akış bitince parça kameranın altında kalıyor.", endMc: "Akış bitince parça makinede kalıyor.",
};
export const isExt = (p: LibProc): p is ExtProc => p in EXT_PROCS;
