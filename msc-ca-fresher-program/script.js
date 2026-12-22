const SVG_ICONS = {
  play: `<svg class="ui-ico" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  pause: `<svg class="ui-ico" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
  moon: `<svg class="ui-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
  sun: `<svg class="ui-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`
};

const generateData = () => {
  const thumbBase = "assets/students/";

  const allAvailableStudents = [
    { name: "Vedang Sawant", linkedin: "https://www.linkedin.com/in/vedangsawant/", image: thumbBase + "vedang-148.webp", company: "Flipkart" },
    { name: "Gaurav Jaat", linkedin: "https://www.linkedin.com/in/gauravjaat/", image: thumbBase + "gaurav-148.webp", company: "DE Shaw" },
    { name: "Kanchan Kulhria", linkedin: "https://www.linkedin.com/in/kanchankulhria/", image: thumbBase + "kanchan-148.webp", company: "Amazon" },
    { name: "Anisha Joshi", linkedin: "https://www.linkedin.com/in/anishajoshi76/", image: thumbBase + "joshi-148.webp", company: "Godrej Agrovet" },
    { name: "Khushi Gandhi", linkedin: "https://www.linkedin.com/in/khushi-gandhi-40a37a242/", image: thumbBase + "khushi-148.webp", company: "Morgan Stanley" },
    { name: "Rohit Varma", linkedin: "https://www.linkedin.com/in/rohit-varma-0bb4792b8/", image: thumbBase + "varma-148.webp", company: "Cummins" },
    { name: "Ishaan Isham", linkedin: "https://www.linkedin.com/in/ishaanisham/", image: thumbBase + "ishaan-148.webp", company: "UBS" },
    { name: "Simran Singh", linkedin: "https://www.linkedin.com/in/simransingh-ca-aspirant/", image: thumbBase + "simran-148.webp", company: "Amazon" },
    { name: "Ananya Gupta", linkedin: "https://www.linkedin.com/in/ananyagupta-ca", image: thumbBase + "ananya-148.webp", company: "Amazon" },
    { name: "Anisha Mehta", linkedin: "https://www.linkedin.com/in/anisha-mehta1/", image: thumbBase + "anisha-mehta-148.webp", company: "Adani" },
    { name: "Aarushi Agarwal", linkedin: "https://www.linkedin.com/in/aarushi-agarwal003/", image: thumbBase + "aarushi-148.webp", company: "Mizuho Bank" },
    { name: "Vindhya Gupta", linkedin: "https://www.linkedin.com/in/vindhya-gupta/", image: thumbBase + "vindhya-148.webp", company: "Hindustan Times" },
    { name: "Vishal Sharma", linkedin: "https://www.linkedin.com/in/vishal-sharma057/", image: thumbBase + "vishal-148.webp", company: "Bajaj Finance" },
    { name: "Chery Lunia", linkedin: "https://www.linkedin.com/in/cheryluniya/", image: thumbBase + "chery-148.webp", company: "Goldman Sachs" },
    { name: "Chandini Meher", linkedin: "https://www.linkedin.com/in/chandini-meher/", image: thumbBase + "chandini-148.webp", company: "HDFC Bank" },
    { name: "Kirti Yadav", linkedin: "https://www.linkedin.com/in/kirtiyadav07/", image: thumbBase + "kirti-148.webp", company: "DLF" },
    { name: "Raunaq Verma", linkedin: "https://www.linkedin.com/in/raunaqverma17662/", image: thumbBase + "raunaq-148.webp", company: "HDFC Bank" },
    { name: "Kavin S", linkedin: "https://www.linkedin.com/in/s-kavin/", image: thumbBase + "kavin-148.webp", company: "Ashok Leyland" },
    { name: "Aishwarya Lakshmi", linkedin: "https://www.linkedin.com/in/aishwary0406/", image: thumbBase + "aishwarye-148.webp", company: "Flipkart" },
    { name: "Shreya Jain", linkedin: "https://www.linkedin.com/in/shreya-jain03/", image: thumbBase + "shreya-148.webp", company: "ONGC" },
    { name: "Sakshi Suryavanshi", linkedin: "https://www.linkedin.com/in/sakshiasuryavanshi/", image: thumbBase + "sakshi-148.webp", company: "ZF" },
    { name: "Deepanshu Jain", linkedin: "https://www.linkedin.com/in/deepanshu-jain-23078822a/", image: thumbBase + "deepanshu-148.webp", company: "Henkel" },
    { name: "Chandra Lekha", linkedin: "https://www.linkedin.com/in/chandralekhauckoo", image: thumbBase + "chandra-148.webp", company: "ITC" },
    { name: "Rahul Koli", linkedin: "https://www.linkedin.com/in/rahulkoli15/", image: thumbBase + "koli-148.webp", company: "Morgan Stanley" },
    { name: "Anisha Shah", linkedin: "https://www.linkedin.com/in/anisha-shah25/", image: thumbBase + "anisha-148.webp", company: "UBS" },
    { name: "Arbaz Jakate", linkedin: "https://www.linkedin.com/in/arbaz-jakate/", image: thumbBase + "arbaz-148.webp", company: "Mondelez" },
    { name: "Monisha Agrawala", linkedin: "https://www.linkedin.com/in/monisha-agrawala-/", image: thumbBase + "monisha-148.webp", company: "Goldman Sachs" },
    { name: "Hari Karnati", linkedin: "https://www.linkedin.com/in/hari-karnati", image: thumbBase + "karnati-148.webp", company: "Amazon" },
    { name: "Devang Sinsinwar", linkedin: "https://www.linkedin.com/in/devang-sinsinwar/", image: thumbBase + "devang-148.webp", company: "Intel" },
    { name: "Viddhi S Mittal", linkedin: "https://www.linkedin.com/in/viddhismittal/", image: thumbBase + "viddhi-148.webp", company: "Amazon" },
    { name: "Priya Jain", linkedin: "https://www.linkedin.com/in/priyaaajain/", image: thumbBase + "priya-148.webp", company: "Amazon" },
    { name: "Charu Kewalramani", linkedin: "https://www.linkedin.com/in/charu-kewalramani-40a55930b/", image: thumbBase + "charu-148.webp", company: "DE Shaw" },
    { name: "Pooja Kedia", linkedin: "https://www.linkedin.com/in/pooja-kedia-2578a1214/", image: thumbBase + "pooja-148.webp", company: "HSBC" },
    { name: "Piyu Jain", linkedin: "https://www.linkedin.com/in/piyujain/", image: thumbBase + "piyu-148.webp", company: "Reliance" },
    { name: "Diksha Borse", linkedin: "https://www.linkedin.com/in/diksha-borse/", image: thumbBase + "diksha-148.webp", company: "Amazon" },
    { name: "Dev Mundra", linkedin: "https://www.linkedin.com/in/devmundra2003/", image: thumbBase + "dev-148.webp", company: "UBS" },
    { name: "Anisha Nagwani", linkedin: "https://www.linkedin.com/in/anisha-nagwani/", image: thumbBase + "nagwani-148.webp", company: "Barclays" },
    { name: "Sajal Mittal", linkedin: "https://www.linkedin.com/in/sajalmittal15/", image: thumbBase + "sajal-148.webp", company: "PepsiCo" },
    { name: "Abhishek Puranik", linkedin: "https://www.linkedin.com/in/abhishek-puranik221b/", image: thumbBase + "abhishek-puranik-148.webp", company: "BPCL" },
    { name: "NSR Varma", linkedin: "https://www.linkedin.com/in/varmansr/", image: thumbBase + "nsr-varma-148.webp", company: "Alivira" },
    { name: "Harsh Yadav", linkedin: "https://www.linkedin.com/in/fcaharshyadav/", image: thumbBase + "harsh-yadav-148.webp", company: "Avery Dennison" },
    { name: "Nandana Krishnadas", linkedin: "https://www.linkedin.com/in/nandana-krishnadas-120247318/", image: thumbBase + "nandana-148.webp", company: "Amazon" },
    { name: "Muskan Chawla", linkedin: "https://www.linkedin.com/in/muskan-chawla-b994152a9/", image: thumbBase + "muskan-chawla-148.webp", company: "Whitewater Advisory" },
    { name: "P Hritish Kumar", linkedin: "https://www.linkedin.com/in/hritishkumar/", image: thumbBase + "hritish-148.webp", company: "DLF" },
    { name: "Aakanksha Lolge", linkedin: "https://www.linkedin.com/in/aakankshalolge/", image: thumbBase + "aakanksha-lolge-148.webp", company: "BPCL" },
    { name: "Harinee Selvam", linkedin: "https://www.linkedin.com/in/harinee-selvam-a03416204/", image: thumbBase + "harinee-selvam-148.webp", company: "Flipkart" },
    { name: "Pratik Ulhas Naik", linkedin: "https://www.linkedin.com/in/naik-pratik/", image: thumbBase + "pratik-naik-protiviti-148.webp", company: "Protiviti" },
    { name: "Stephen DCosta", linkedin: "https://www.linkedin.com/in/stephensn6/", image: thumbBase + "stephen-148.webp", company: "UBS" },
    { name: "Khushi Tejani", linkedin: "https://www.linkedin.com/in/khushitejani/", image: thumbBase + "khushi-tejani-bpcl-148.webp", company: "BPCL" },
    { name: "Yash Nema", linkedin: "https://www.linkedin.com/in/yash-nema18/", image: thumbBase + "yash-nema-148.webp", company: "Amazon" },
    { name: "Prathmesh Randive", linkedin: "https://www.linkedin.com/in/prathmesh-randive/", image: thumbBase + "prathmesh-randive-148.webp", company: "UBS" },
    { name: "Vivek Vardhan", linkedin: "https://www.linkedin.com/in/vivek-vardhan-9a05982a1/", image: thumbBase + "vivek-vardhan-148.webp", company: "UBS" },
    { name: "Vishal Jangid", linkedin: "https://www.linkedin.com/in/vishall-jangid/", image: thumbBase + "vishal-jangid-148.webp", company: "PPG Asian Paints" },
    { name: "Swayam Atal", linkedin: "https://www.linkedin.com/in/swayamatal/", image: thumbBase + "swayam-atal-148.webp", company: "Amazon" },
    { name: "Siddhant Naithani", linkedin: "https://www.linkedin.com/in/siddhantnaithani999/", image: thumbBase + "siddhant-naithani-148.webp", company: "Signify" },
    { name: "Sanjana Sivakali", linkedin: "https://www.linkedin.com/in/sanjanasivakali/", image: thumbBase + "sanjana-sivakali-148.webp", company: "Ashok Leyland" },
    { name: "Shiv Pratap Singh", linkedin: "https://www.linkedin.com/in/shiv-pratap-singh-52b721222/", image: thumbBase + "shiv-pratap-singh-148.webp", company: "1MG" },
    { name: "Aditi Tagalpallewar", linkedin: "https://www.linkedin.com/in/aditi-tagalpallewar/", image: thumbBase + "aditi-tagalwellakar-148.webp", company: "UBS" },
    { name: "Shubham Kumar", linkedin: "https://www.linkedin.com/in/shubham-kumar-ca10/", image: thumbBase + "kumar-148.webp", company: "Reliance" },
    { name: "Kamini Jha", linkedin: "https://www.linkedin.com/in/jha-kamini/", image: thumbBase + "kamini-148.webp", company: "HSBC" },
    { name: "Tanya Bhojwani", linkedin: "https://www.linkedin.com/in/tanya-bhojwani/", image: thumbBase + "bhojwani-148.webp", company: "Hindalco Eternia" }
  ];

  const prioritized = [
    "Vedang Sawant|Flipkart",
    "Gaurav Jaat|DE Shaw",
    "Kanchan Kulhria|Amazon",
    "Khushi Gandhi|Morgan Stanley",
    "Chery Lunia|Goldman Sachs",
    "Ishaan Isham|UBS",
    "Anisha Nagwani|Barclays",
    "Pooja Kedia|HSBC",
    "Piyu Jain|Reliance",
    "Chandra Lekha|ITC",
    "Anisha Joshi|Godrej Agrovet",
    "Rohit Varma|Cummins",
    "Charu Kewalramani|DE Shaw",
    "Sajal Mittal|PepsiCo",
    "Shubham Kumar|Reliance",
    "Kamini Jha|HSBC",
    "Tanya Bhojwani|Hindalco Eternia"
  ];

  const byKey = new Map(allAvailableStudents.map((s) => [`${s.name}|${s.company}`, s]));
  const students = [];
  const added = new Set();

  prioritized.forEach((k) => {
    const s = byKey.get(k);
    if (s && !added.has(k)) {
      students.push(s);
      added.add(k);
    }
  });
  allAvailableStudents.forEach((s) => {
    const k = `${s.name}|${s.company}`;
    if (!added.has(k)) {
      students.push(s);
      added.add(k);
    }
  });

  return { students };
};

/* Exact normalized company logo map with intrinsic display dimensions */
const OFFICIAL_COMPANY_LOGOS = {
  "de shaw": { src: "/assets/company-logos/deshaw.svg", w: 92, h: 20 },
  "d. e. shaw & co.": { src: "/assets/company-logos/deshaw.svg", w: 92, h: 20 },
  "amazon": { src: "/assets/company-logos/amazon.svg", w: 66, h: 20 },
  "morgan stanley": { src: "/assets/company-logos/morgan_stanley.svg", w: 80, h: 20 },
  "flipkart": { src: "/assets/company-logos/flipkart.svg", w: 66, h: 20 },
  "ubs": { src: "/assets/company-logos/ubs.svg", w: 55, h: 20 },
  "goldman sachs": { src: "/assets/company-logos/goldman_sachs.svg", w: 45, h: 20 },
  "hdfc bank": { src: "/assets/company-logos/hdfc.svg", w: 108, h: 19 },
  "hsbc": { src: "/assets/company-logos/hsbc.svg", w: 74, h: 20 },
  "reliance": { src: "/assets/company-logos/reliance.svg", w: 29, h: 20 },
  "barclays": { src: "/assets/company-logos/barclays.svg", w: 103, h: 20 },
  "aditya birla": { src: "/assets/company-logos/aditya_birla.svg", w: 33, h: 20 },
  "aditya birla group": { src: "/assets/company-logos/aditya_birla.svg", w: 33, h: 20 },
  "itc": { src: "/assets/company-logos/itc.svg", w: 62, h: 20 },
  "itc limited": { src: "/assets/company-logos/itc.svg", w: 62, h: 20 },
  "kotak mahindra bank": { src: "/assets/company-logos/kotak.svg", w: 74, h: 20 },
  "cipla": { src: "/assets/company-logos/cipla.svg", w: 58, h: 20 },
  "ey": { src: "/assets/company-logos/ey.svg", w: 52, h: 20 },
  "deloitte": { src: "/assets/company-logos/deloitte.svg", w: 80, h: 20 },
  "kpmg": { src: "/assets/company-logos/kpmg.svg", w: 70, h: 20 },
  "pwc": { src: "/assets/company-logos/pwc.svg", w: 65, h: 20 },
  "grant thornton": { src: "/assets/company-logos/grant_thornton.svg", w: 100, h: 20 },
  "bdo": { src: "/assets/company-logos/bdo.svg", w: 63, h: 20 }
};

const getCompanyLogoMarkup = (company) => {
  if (!company) return `<span class="company-text-badge">MSC Alumni</span>`;
  const normalized = company.toLowerCase().trim();
  const official = OFFICIAL_COMPANY_LOGOS[normalized];
  if (official) {
    return `<img src="${official.src}" alt="${company}" width="${official.w}" height="${official.h}" class="company-logo-img" loading="lazy" decoding="async">`;
  }
  return `<span class="company-text-badge">${company}</span>`;
};

/* ─── Hero Verbatim LinkedIn Posts (in-place hydration of 6 static slides = 0.000 CLS, bfcache-clean) ─── */
const initializeLinkedInSpotlight = () => {
  const viewport = document.getElementById("liViewport");
  const dotsWrap = document.getElementById("liDots");
  const counter = document.getElementById("liCounter");
  const announce = document.getElementById("liLiveAnnounce");
  const prevBtn = document.getElementById("liPrevBtn");
  const nextBtn = document.getElementById("liNextBtn");
  const pauseBtn = document.getElementById("liPauseBtn");
  const stage = viewport?.closest(".li-stage");
  if (!viewport) return false;

  const cards = [...viewport.querySelectorAll(".li-card")];
  if (!cards.length) return false;

  let idx = 0;
  let hoverPaused = false;
  let focusPaused = false;
  let userPaused = false;
  let explicitStart = false;
  let onScreen = true;

  const motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  if (motionQuery?.matches) userPaused = true;

  const isAutoSuspended = () => userPaused || (!explicitStart && (hoverPaused || focusPaused));

  // Keep Pause/Start button strictly tied to explicit user preference so hovering to click Pause never flips it into Start
  const paintPauseBtn = () => {
    if (!pauseBtn) return;
    pauseBtn.setAttribute("aria-label", userPaused ? "Start LinkedIn posts rotation" : "Pause LinkedIn posts rotation");
    pauseBtn.innerHTML = userPaused ? SVG_ICONS.play : SVG_ICONS.pause;
  };

  motionQuery?.addEventListener?.("change", (e) => {
    if (e.matches) {
      userPaused = true;
      explicitStart = false;
      paintPauseBtn();
    }
  });

  const showSlide = (nextIdx, isManual = false) => {
    idx = (nextIdx + cards.length) % cards.length;
    cards.forEach((card, i) => {
      const active = i === idx;
      card.classList.toggle("is-active", active);
      if (active) {
        card.removeAttribute("aria-hidden");
        card.removeAttribute("inert");
      } else {
        card.setAttribute("aria-hidden", "true");
        card.setAttribute("inert", "");
      }
    });
    if (counter) counter.textContent = `${idx + 1} / ${cards.length}`;
    if (dotsWrap) {
      dotsWrap.querySelectorAll(".li-dot").forEach((dot, i) => {
        const active = i === idx;
        dot.classList.toggle("is-active", active);
        dot.setAttribute("aria-current", active ? "true" : "false");
      });
    }
    if (isManual && announce) {
      const name = cards[idx].dataset.liName || "";
      const title = cards[idx].dataset.liTitle || "";
      announce.textContent = `Showing ${idx + 1} of ${cards.length}: ${name}, ${title}`;
    }
  };

  if (dotsWrap) {
    dotsWrap.innerHTML = cards
      .map((c, i) => `<button type="button" class="li-dot${i === 0 ? " is-active" : ""}" aria-current="${i === 0 ? "true" : "false"}" aria-label="Show ${c.dataset.liName || `slide ${i + 1}`}'s post"></button>`)
      .join("");
    dotsWrap.querySelectorAll(".li-dot").forEach((dot, i) => {
      dot.addEventListener("click", () => {
        userPaused = true;
        explicitStart = false;
        paintPauseBtn();
        showSlide(i, true);
      });
    });
  }

  prevBtn?.addEventListener("click", () => {
    userPaused = true;
    explicitStart = false;
    paintPauseBtn();
    showSlide(idx - 1, true);
  });
  nextBtn?.addEventListener("click", () => {
    userPaused = true;
    explicitStart = false;
    paintPauseBtn();
    showSlide(idx + 1, true);
  });
  pauseBtn?.addEventListener("click", () => {
    if (userPaused) {
      userPaused = false;
      hoverPaused = false;
      focusPaused = false;
      explicitStart = true;
    } else {
      userPaused = true;
      explicitStart = false;
    }
    paintPauseBtn();
  });

  if (stage) {
    stage.addEventListener("mouseenter", () => {
      hoverPaused = true;
      explicitStart = false;
    });
    stage.addEventListener("mouseleave", () => {
      hoverPaused = false;
    });
    stage.addEventListener("focusin", () => {
      focusPaused = true;
      explicitStart = false;
    });
    stage.addEventListener("focusout", (e) => {
      if (!stage.contains(e.relatedTarget)) {
        focusPaused = false;
      }
    });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => {
        onScreen = entries[0].isIntersecting;
      }).observe(stage);
    }
  }

  paintPauseBtn();
  showSlide(0, false);

  setInterval(() => {
    if (!isAutoSuspended() && onScreen && !document.hidden) {
      showSlide(idx + 1, false);
    }
  }, 6000);
  return true;
};

/* ─── Placed Students Carousel: Bounded Tail Buffer, Exact Card Snap, Viewport-Intersected Tabbability ─── */
const initializeCarousel = () => {
  const { students } = generateData();
  const carousel = document.getElementById("studentCarousel");
  const carouselContainer = document.getElementById("studentCarouselContainer");
  const marquee = document.getElementById("logosMarquee");
  const motionPauseBtn = document.getElementById("marqueePauseBtn");
  const studentAnnounce = document.getElementById("studentLiveAnnounce");
  const prevBtn = document.getElementById("studentCarouselPrev");
  const nextBtn = document.getElementById("studentCarouselNext");
  if (!carousel || !carouselContainer) return false;

  carousel.innerHTML = "";

  // Zero-clone DOM-recycling list: every visible card is always a live, interactive original card
  const cards = [];
  students.forEach((student) => {
    if (!student.image) return;
    const num = cards.length + 1;
    const card = document.createElement("div");
    card.className = "student-card";
    card.dataset.studentName = student.name;
    card.dataset.studentCompany = student.company;
    card.dataset.studentNum = String(num);
    const loadingAttr = num <= 6 ? "eager" : "lazy";
    card.innerHTML = `
      <div class="student-avatar-ring">
        <img src="${student.image}" alt="" width="74" height="74" loading="${loadingAttr}" decoding="async" draggable="false" onerror="this.onerror=null; this.src='/assets/icon-70x70.png';" />
      </div>
      <p class="student-name">${student.name}</p>
      <div class="student-company-logo">${getCompanyLogoMarkup(student.company)}</div>
      ${
        student.linkedin && student.linkedin !== "N/A"
          ? `<a href="${student.linkedin}" class="linkedin-pill-btn" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn: ${student.name}">
              <svg viewBox="0 0 24 24" style="width:12px; height:12px; fill:currentColor; flex-shrink:0;" aria-hidden="true">
                <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/>
              </svg>
              <span>LinkedIn</span>
            </a>`
          : ""
      }
    `;
    carousel.appendChild(card);
    const link = card.querySelector("a");
    if (link) link.tabIndex = -1;
    cards.push({ card, link, name: student.name, company: student.company, num, tabbable: false, linkOffset: 0, linkWidth: 0 });
  });

  const totalCards = cards.length;
  if (!totalCards) return false;
  let cardWidth = 212;
  let stride = 228;
  let containerWidth = 0;
  let position = 0; // Always normalized in (-stride, 0]
  const tabbableItems = new Set();

  // O(visible) cached-geometry tabindex sync with full stale-tabbable cleanup (safe on large reverse drags)
  const syncVisibleTabOrder = () => {
    if (!containerWidth || !stride) return;
    const scanMax = Math.min(totalCards, Math.ceil((containerWidth + stride) / stride) + 2);
    const nextTabbable = new Set();
    for (let i = 0; i < scanMax; i++) {
      const item = cards[i];
      if (!item.link) continue;
      const cardLeft = position + i * stride;
      const linkLeft = cardLeft + item.linkOffset;
      const linkRight = linkLeft + (item.linkWidth || cardWidth);
      if (linkLeft >= -2 && linkRight <= containerWidth + 2) {
        nextTabbable.add(item);
      }
    }
    for (const item of tabbableItems) {
      if (!nextTabbable.has(item)) {
        item.link.tabIndex = -1;
        item.tabbable = false;
        tabbableItems.delete(item);
      }
    }
    for (const item of nextTabbable) {
      if (!tabbableItems.has(item)) {
        item.link.tabIndex = 0;
        item.tabbable = true;
        tabbableItems.add(item);
      }
    }
    // WCAG 2.4.7: if resize/remeasurement narrowed an already-focused student link off-screen, move focus cleanly onto the nearest visible control
    const activeEl = document.activeElement;
    if (activeEl && carousel.contains(activeEl)) {
      const focusedIdx = cards.findIndex((item) => item.link === activeEl || item.card.contains(activeEl));
      if (focusedIdx >= 0 && !tabbableItems.has(cards[focusedIdx])) {
        let nearest = null;
        let bestDist = Infinity;
        for (let i = 0; i < totalCards; i++) {
          if (tabbableItems.has(cards[i])) {
            const dist = Math.abs(i - focusedIdx);
            if (dist < bestDist) {
              bestDist = dist;
              nearest = cards[i];
            }
          }
        }
        const fallbackTarget = nearest?.link || prevBtn || nextBtn || motionPauseBtn;
        if (fallbackTarget && typeof fallbackTarget.focus === "function") {
          fallbackTarget.focus({ preventScroll: true });
        }
      }
    }
  };

  const recycleAndApply = (nextPos) => {
    position = nextPos;
    if (stride > 0 && totalCards > 1) {
      while (position <= -stride) {
        const first = cards.shift();
        if (first.link && first.tabbable) {
          first.link.tabIndex = -1;
          first.tabbable = false;
          tabbableItems.delete(first);
        }
        carousel.appendChild(first.card);
        cards.push(first);
        position += stride;
      }
      while (position > 0) {
        const last = cards.pop();
        carousel.insertBefore(last.card, carousel.firstChild);
        cards.unshift(last);
        position -= stride;
      }
    }
    carousel.style.transform = `translateX(${position}px)`;
    syncVisibleTabOrder();
  };

  const measureGeometry = () => {
    containerWidth = carouselContainer?.clientWidth || 0;
    if (totalCards > 0) {
      const w = cards[0].card.offsetWidth;
      if (w > 0) cardWidth = w;
    }
    if (totalCards > 1) {
      const measuredStride = cards[1].card.offsetLeft - cards[0].card.offsetLeft;
      if (measuredStride > 0) stride = measuredStride;
    }
    // Reset tracked tabbable Set alongside DOM tabindex so remeasurement/resize restores exact visible links
    tabbableItems.clear();
    for (let i = 0; i < totalCards; i++) {
      const item = cards[i];
      if (item.link) {
        const cardRect = item.card.getBoundingClientRect();
        const linkRect = item.link.getBoundingClientRect();
        item.linkOffset = cardRect.width > 0 ? (linkRect.left - cardRect.left) : item.link.offsetLeft;
        item.linkWidth = linkRect.width > 0 ? linkRect.width : (item.link.offsetWidth || 84);
        item.link.tabIndex = -1;
        item.tabbable = false;
      }
    }
    recycleAndApply(position);
  };

  measureGeometry();
  window.addEventListener("resize", measureGeometry);
  setTimeout(measureGeometry, 150);

  const speed = 0.55;
  let animationId = null;
  let lastTime = 0;
  let onScreen = true;
  let hoverPaused = false;
  let focusPaused = false;
  let userPaused = false;
  let motionOptedIn = false;
  let pointerId = null;
  let dragging = false;
  let dragLocked = false;
  let startX = 0;
  let startY = 0;
  let lastDragX = 0;

  const motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  if (motionQuery?.matches) userPaused = true;

  // WCAG 2.5.3: visible span text IS the button's accessible name (zero conflicting aria-label)
  const paintMotionBtn = () => {
    if (!motionPauseBtn) return;
    motionPauseBtn.innerHTML = `${userPaused ? SVG_ICONS.play : SVG_ICONS.pause}<span>${userPaused ? "Start motion" : "Pause motion"}</span>`;
    marquee?.classList.toggle("is-paused", userPaused);
    marquee?.classList.toggle("is-motion-opted-in", motionOptedIn && !userPaused);
  };

  motionQuery?.addEventListener?.("change", (e) => {
    if (e.matches) {
      userPaused = true;
      motionOptedIn = false;
      paintMotionBtn();
    }
  });

  motionPauseBtn?.addEventListener("click", () => {
    userPaused = !userPaused;
    if (!userPaused) {
      motionOptedIn = true;
      hoverPaused = false;
      focusPaused = false;
    }
    paintMotionBtn();
    if (!userPaused && onScreen && !dragging && animationId === null) {
      lastTime = 0;
      animationId = requestAnimationFrame(animate);
    }
  });
  paintMotionBtn();

  const announceLeading = () => {
    if (!studentAnnounce || !cards[0]) return;
    const lead = cards[0];
    studentAnnounce.textContent = `Showing ${lead.name} at ${lead.company}, ${lead.num} of ${totalCards}`;
  };

  // Snap cleanly to exact live card edges in both directions (zero inert clones)
  prevBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    userPaused = true;
    paintMotionBtn();
    if (position < -4) {
      recycleAndApply(0);
    } else if (totalCards > 1) {
      const last = cards.pop();
      carousel.insertBefore(last.card, carousel.firstChild);
      cards.unshift(last);
      recycleAndApply(0);
    }
    announceLeading();
  });

  nextBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    userPaused = true;
    paintMotionBtn();
    if (totalCards > 1) {
      const first = cards.shift();
      if (first.link && first.tabbable) {
        first.link.tabIndex = -1;
        first.tabbable = false;
        tabbableItems.delete(first);
      }
      carousel.appendChild(first.card);
      cards.push(first);
      recycleAndApply(0);
    }
    announceLeading();
  });

  if (carouselContainer) {
    carouselContainer.addEventListener("mouseenter", () => { hoverPaused = true; });
    carouselContainer.addEventListener("mouseleave", () => { hoverPaused = false; });
    carouselContainer.addEventListener("focusin", () => {
      focusPaused = true;
      userPaused = true;
      paintMotionBtn();
    });
    carouselContainer.addEventListener("focusout", (e) => {
      if (!carouselContainer.contains(e.relatedTarget)) {
        focusPaused = false;
      }
    });
  }

  function animate(currentTime) {
    if (!onScreen || userPaused) {
      animationId = null;
      return;
    }
    if (!lastTime) lastTime = currentTime;
    const delta = Math.min(currentTime - lastTime, 64);

    if (!hoverPaused && !focusPaused && !dragging) {
      recycleAndApply(position - speed * (delta / 16));
    }

    lastTime = currentTime;
    animationId = requestAnimationFrame(animate);
  }

  if ("IntersectionObserver" in window && carouselContainer) {
    new IntersectionObserver((entries) => {
      onScreen = entries[0].isIntersecting;
      if (onScreen && !dragging && !userPaused && animationId === null) {
        lastTime = 0;
        animationId = requestAnimationFrame(animate);
      }
    }).observe(carouselContainer);
  }

  carousel.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest("a, button")) return;
    pointerId = e.pointerId;
    dragging = true;
    dragLocked = e.pointerType === "mouse";
    startX = e.clientX;
    startY = e.clientY;
    lastDragX = e.clientX;
    if (dragLocked) {
      e.preventDefault();
      carousel.setPointerCapture?.(e.pointerId);
      carousel.style.cursor = "grabbing";
    }
  });

  carousel.addEventListener("pointermove", (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!dragLocked) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
        dragging = false;
        pointerId = null;
        return;
      }
      if (Math.abs(dx) > 8) {
        dragLocked = true;
        lastDragX = e.clientX;
        carousel.setPointerCapture?.(e.pointerId);
        carousel.style.cursor = "grabbing";
      } else {
        return;
      }
    }
    const step = (e.clientX - lastDragX) * 1.1;
    lastDragX = e.clientX;
    recycleAndApply(position + step);
  });

  const endPointerDrag = (e) => {
    if (!dragging || (e && pointerId !== null && e.pointerId !== pointerId)) return;
    if (pointerId !== null && carousel.hasPointerCapture?.(pointerId)) {
      try { carousel.releasePointerCapture(pointerId); } catch (_) {}
    }
    dragging = false;
    dragLocked = false;
    pointerId = null;
    carousel.style.cursor = "grab";
    lastTime = 0;
    if (onScreen && !userPaused && animationId === null) {
      animationId = requestAnimationFrame(animate);
    }
  };

  carousel.addEventListener("pointerup", endPointerDrag);
  carousel.addEventListener("pointercancel", endPointerDrag);
  carousel.addEventListener("lostpointercapture", endPointerDrag);

  if (!userPaused) {
    animationId = requestAnimationFrame(animate);
  }
  return true;
};

/* ─── Live Portal Preview: WAI-ARIA Tabs + Native Radio FP&A Quiz + Lazy-Loaded CTC Engine ─── */
const initializePortalTry = () => {
  const tabs = [...document.querySelectorAll(".try-tab")];
  const ctcResult = document.getElementById("ctcResult");
  if (!tabs.length || !ctcResult) return false;
  let ctcHydrated = false;
  let ctcHydrating = null;

  // Fallback data matches dynamically derived notes 100% character-for-character (zero jump after hydration)
  const ctcData = {
    "big4-india": {
      ctc: "₹12.0 LPA",
      fixed: "₹9.84L (82%)",
      inhand: "₹68,981 / mo",
      monthly: 68981,
      taxYear: "2026-27",
      note: "This sample offer uses 82% fixed pay (₹9.84L), 18% variable bonus, and 12% PF on Basic."
    },
    "corporate-fpa": {
      ctc: "₹13.0 LPA",
      fixed: "₹11.70L (90%)",
      inhand: "₹82,248 / mo",
      monthly: 82248,
      taxYear: "2026-27",
      note: "This sample offer uses 90% fixed pay (₹11.70L) and a 10% annual bonus, with employer PF and gratuity included in CTC."
    },
    "gcc-r2r": {
      label: "MNC GCC",
      ctc: "₹11.0 LPA",
      fixed: "₹9.68L (88%)",
      inhand: "₹71,278 / mo",
      monthly: 71278,
      taxYear: "2026-27",
      note: "This offer has 88% fixed pay (₹9.68L), with PF capped at ₹3,000 a month each. Its estimated monthly take-home is ₹2,297 higher than the ₹12L Big 4 example."
    },
    "global-bank": {
      label: "Global Bank",
      ctc: "₹18.0 LPA",
      fixed: "₹15.84L (88%)",
      inhand: "₹1,04,026 / mo",
      monthly: 104026,
      taxYear: "2026-27",
      note: "This sample offer uses 88% fixed pay (₹15.84L) plus an additional ₹1L joining bonus outside the ₹18L headline CTC (excluded from regular monthly pay, with a 12-month clawback) and a discretionary year-end bonus."
    }
  };
  ctcData["big4-india"].label = "Big 4 India";
  ctcData["corporate-fpa"].label = "Corporate FP&A";

  const ctcLive = document.getElementById("ctcLiveAnnounce");
  const ctcPills = [...document.querySelectorAll(".ctc-pill")];
  let activePresetKey = "big4-india";
  let ctcNodes = null;
  let lastPaintedSig = "";

  // Build CTC DOM structure once and update text in place so open <details> & summary focus survive hydration
  const ensureCtcDom = () => {
    if (ctcNodes || !ctcResult) return ctcNodes;
    ctcResult.innerHTML = `
      <div class="ctc-stats">
        <div class="ctc-stat">
          <small>Headline CTC</small>
          <strong data-ctc-field="ctc"></strong>
        </div>
        <div class="ctc-stat">
          <small>Fixed pay</small>
          <strong data-ctc-field="fixed"></strong>
        </div>
        <div class="ctc-stat ctc-stat--accent">
          <small>Est. fixed monthly in-hand</small>
          <strong data-ctc-field="inhand"></strong>
          <span class="ctc-sub">Excl. variable bonus</span>
        </div>
      </div>
      <p class="ctc-note" data-ctc-field="note"></p>
      <p class="ctc-tax-footnote" data-ctc-field="footnote"></p>
      <details class="ctc-details">
        <summary>Tax &amp; deduction assumptions</summary>
        <p data-ctc-field="assumptions"></p>
      </details>
    `;
    ctcNodes = {
      ctc: ctcResult.querySelector('[data-ctc-field="ctc"]'),
      fixed: ctcResult.querySelector('[data-ctc-field="fixed"]'),
      inhand: ctcResult.querySelector('[data-ctc-field="inhand"]'),
      note: ctcResult.querySelector('[data-ctc-field="note"]'),
      footnote: ctcResult.querySelector('[data-ctc-field="footnote"]'),
      assumptions: ctcResult.querySelector('[data-ctc-field="assumptions"]')
    };
    return ctcNodes;
  };

  const paintCtc = (key, announce = false) => {
    activePresetKey = key;
    const d = ctcData[key];
    const nodes = ensureCtcDom();
    if (!d || !nodes) return;
    const sig = `${key}|${d.ctc}|${d.fixed}|${d.inhand}|${d.taxYear}|${d.note}`;
    if (sig !== lastPaintedSig) {
      lastPaintedSig = sig;
      nodes.ctc.textContent = d.ctc;
      nodes.fixed.textContent = d.fixed;
      nodes.inhand.textContent = d.inhand;
      nodes.note.textContent = d.note;
      nodes.footnote.textContent = `Estimated with MSC’s Tax Year ${d.taxYear} New Regime calculator after PF, gratuity, insurance, professional tax, and TDS (variable bonus excluded).`;
      nodes.assumptions.textContent = `Under the calculator’s salary-only Tax Year ${d.taxYear} New Regime assumptions for eligible resident individuals, ₹12.75L gross salary becomes ₹12L taxable income after the ₹75,000 standard deduction, where the applicable rebate brings income tax to zero (special-rate income is taxed separately).`;
    }
    if (announce && ctcLive) {
      ctcLive.textContent = `${d.label || key}: estimated ${d.inhand.replace(" / mo", " a month")} in hand`;
    }
  };

  // Every displayed figure in the note is derived from live preset & engine outputs
  const derivePresetNote = (preset, out, resultsById) => {
    const fixedLakhs = (out.annualFixedCTC / 100000).toFixed(2);
    const varPct = Math.max(0, 100 - Number(preset.fixedPct));
    if (preset.id === "big4-india") {
      return `This sample offer uses ${preset.fixedPct}% fixed pay (₹${fixedLakhs}L), ${varPct}% variable bonus, and 12% PF on Basic.`;
    }
    if (preset.id === "corporate-fpa") {
      return `This sample offer uses ${preset.fixedPct}% fixed pay (₹${fixedLakhs}L) and a ${varPct}% annual bonus, with employer PF and gratuity included in CTC.`;
    }
    if (preset.id === "gcc-r2r") {
      const pfMo = Math.round(out.employeePF / 12).toLocaleString("en-IN");
      const big4 = resultsById.get("big4-india");
      const diff = big4 ? Math.round(out.monthlyFixedInHand - big4.out.monthlyFixedInHand) : 0;
      const diffSentence = big4 && diff > 0
        ? ` Its estimated monthly take-home is ₹${diff.toLocaleString("en-IN")} higher than the ₹${Number(big4.preset.ctc).toFixed(0)}L Big 4 example.`
        : "";
      return `This offer has ${preset.fixedPct}% fixed pay (₹${fixedLakhs}L), with PF capped at ₹${pfMo} a month each.${diffSentence}`;
    }
    if (preset.id === "global-bank" && preset.joiningBonus > 0) {
      const jbLakhs = (preset.joiningBonus / 100000).toFixed(preset.joiningBonus % 100000 === 0 ? 0 : 1);
      const outsideNote = preset.joiningBonusInCTC === false
        ? `outside the ₹${Number(preset.ctc).toFixed(0)}L headline CTC`
        : `inside headline Year-1 CTC`;
      const claw = preset.clawbackMonths ? `, with a ${preset.clawbackMonths}-month clawback` : "";
      return `This sample offer uses ${preset.fixedPct}% fixed pay (₹${fixedLakhs}L) plus an additional ₹${jbLakhs}L joining bonus ${outsideNote} (excluded from regular monthly pay${claw}) and a discretionary year-end bonus.`;
    }
    return `This sample offer uses ${preset.fixedPct}% fixed pay (₹${fixedLakhs}L).`;
  };

  const loadScriptOnce = (src) => new Promise((resolve, reject) => {
    if (window.MSCFresherCTCCalculator) return resolve();
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", reject, { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error("Failed to load " + src)); };
    document.head.appendChild(s);
  });

  const hydrateCtcEngine = () => {
    if (ctcHydrated) return Promise.resolve();
    if (ctcHydrating) return ctcHydrating;
    ctcHydrating = (async () => {
      try {
        await loadScriptOnce("/scripts/fresher-ctc-calculator.js");
        const calc = window.MSCFresherCTCCalculator;
        if (!calc || typeof calc.calculate !== "function" || !calc.DATA_URL) return;
        const res = await fetch(calc.DATA_URL);
        if (!res.ok) return;
        const catalog = await res.json();
        if (!catalog || !Array.isArray(catalog.presets)) return;

        const resultsById = new Map();
        catalog.presets.forEach((preset) => {
          if (!ctcData[preset.id]) return;
          const out = calc.calculate(preset);
          resultsById.set(preset.id, { preset, out });
        });
        if (!resultsById.size) return;

        const taxYear = catalog.taxYear || "2026-27";
        resultsById.forEach(({ preset, out }) => {
          const fixedLakhs = (out.annualFixedCTC / 100000).toFixed(2);
          ctcData[preset.id] = {
            label: ctcData[preset.id]?.label || preset.id,
            ctc: `₹${Number(preset.ctc).toFixed(1)} LPA`,
            fixed: `₹${fixedLakhs}L (${preset.fixedPct}%)`,
            inhand: `${calc.inr(out.monthlyFixedInHand)} / mo`,
            monthly: out.monthlyFixedInHand,
            taxYear,
            note: derivePresetNote(preset, out, resultsById)
          };
        });
        ctcHydrated = true;
        paintCtc(activePresetKey, false);
      } catch (_) {
        // Fallback remains intact
      } finally {
        if (!ctcHydrated) ctcHydrating = null;
      }
    })();
    return ctcHydrating;
  };

  const activateTab = (tab, moveFocus = false) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", String(on));
      t.setAttribute("tabindex", on ? "0" : "-1");
      const panel = document.getElementById(t.getAttribute("aria-controls"));
      if (panel) panel.hidden = !on;
    });
    if (tab.id === "tabCtc") hydrateCtcEngine();
    if (moveFocus) tab.focus();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => activateTab(tab, false));
    tab.addEventListener("keydown", (e) => {
      let next = null;
      if (e.key === "ArrowRight") next = (index + 1) % tabs.length;
      else if (e.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = tabs.length - 1;
      if (next !== null) {
        e.preventDefault();
        activateTab(tabs[next], true);
      }
    });
  });

  // Tab 1: FP&A Native Radio Group Quiz (fpa-1.json exact volume/price attribution)
  const simRadios = [...document.querySelectorAll('input[name="fpa-cfo-note"]')];
  const simLabels = [...document.querySelectorAll(".sim-opt")];
  const simBestBadge = document.getElementById("simBestBadge");
  const simFeedback = document.getElementById("simFeedback");

  const responses = {
    timing: {
      good: false,
      text: "Name the driver instead: the delayed café opening cost ₹23.66L in volume (offset by ₹4.46L in higher prices, leaving −₹19.20L net), while packaged coffee added +₹7.51L."
    },
    driver: {
      good: true,
      text: "Spot on. The delayed opening cost ₹23.66L in volume, while higher prices recovered ₹4.46L, leaving café revenue ₹19.20L below plan alongside +₹7.51L from packaged coffee."
    },
    pct: {
      good: false,
      text: "The −3.6% total is right, and naming the drivers makes it actionable: the delayed café opening (−₹19.20L net) and packaged coffee (+₹7.51L)."
    }
  };

  simRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      const key = radio.value;
      const res = responses[key];
      if (!res) return;
      simLabels.forEach((lbl) => {
        lbl.classList.remove("is-right", "is-picked");
      });
      const pickedLabel = radio.closest(".sim-opt");
      const bestLabel = document.querySelector('.sim-opt[data-sim="driver"]');
      if (pickedLabel) pickedLabel.classList.add(res.good ? "is-right" : "is-picked");
      if (bestLabel) bestLabel.classList.add("is-right");
      if (simBestBadge) simBestBadge.hidden = false;
      if (simFeedback) {
        simFeedback.textContent = res.text;
        simFeedback.classList.toggle("is-good", res.good);
      }
    });
  });

  ctcPills.forEach((pill) => {
    pill.addEventListener("click", () => {
      ctcPills.forEach((p) => {
        const active = p === pill;
        p.classList.toggle("is-active", active);
        p.setAttribute("aria-pressed", String(active));
      });
      paintCtc(pill.dataset.preset, true);
      hydrateCtcEngine();
    });
  });

  paintCtc(activePresetKey, false);
  return true;
};

/* ─── Pickers (10 Days + FAQs) with Clean Focus Management ─── */
const WIDE_QUERY = "(min-width: 1025px)";

const initializePickers = () => {
  const wide = window.matchMedia(WIDE_QUERY);
  let initialized = 0;
  document.querySelectorAll("[data-picker]").forEach((root) => {
    const items = [...root.children].filter((el) => el.classList.contains("pk-item"));
    if (!items.length) return;
    initialized++;
    const shown = () => items.filter((item) => !item.hidden);
    const current = () => items.find((item) => item.classList.contains("is-active") && !item.hidden);

    const setActive = (target, moveFocus = false) => {
      items.forEach((item) => {
        const on = item === target;
        item.classList.toggle("is-active", on);
        item.querySelector(".pk-btn")?.setAttribute("aria-expanded", String(on));
      });
      if (moveFocus && target) {
        const panel = target.querySelector(".pk-panel");
        const btn = target.querySelector(".pk-btn");
        if (wide.matches && panel) {
          panel.focus({ preventScroll: true });
        } else if (btn) {
          btn.focus({ preventScroll: false });
          requestAnimationFrame(() => {
            const top = btn.getBoundingClientRect().top;
            if (top < 76) window.scrollBy({ top: top - 86, behavior: "auto" });
          });
        }
      }
    };

    const refresh = () => {
      const active = current();
      if (wide.matches && !active) {
        setActive(shown()[0] || null);
      }
    };

    items.forEach((item) => {
      const button = item.querySelector(".pk-btn");
      button?.addEventListener("click", () => {
        const isOn = item.classList.contains("is-active");
        if (wide.matches) {
          if (!isOn) setActive(item);
          return;
        }
        setActive(isOn ? null : item);
        if (isOn) return;
        requestAnimationFrame(() => {
          const top = button.getBoundingClientRect().top;
          if (top < 76) window.scrollBy({ top: top - 86, behavior: "auto" });
        });
      });

      item.querySelectorAll("[data-step]").forEach((stepButton) => {
        stepButton.addEventListener("click", () => {
          const list = shown();
          let next = list.indexOf(item) + Number(stepButton.dataset.step);
          if (stepButton.hasAttribute("data-wrap")) next = (next + list.length) % list.length;
          if (list[next]) setActive(list[next], true);
        });
      });
    });

    wide.addEventListener("change", refresh);
    refresh();
  });
  return initialized > 0;
};

/* ─── Scroll Reveal ─── */
const initializeReveal = () => {
  const items = [...document.querySelectorAll("[data-reveal]")];
  if (!items.length) {
    document.documentElement.classList.add("reveal-ready");
    return true;
  }
  if (!("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("is-in"));
    document.documentElement.classList.add("reveal-ready");
    return true;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-in");
      observer.unobserve(entry.target);
    });
  }, { rootMargin: "0px 0px 80px 0px", threshold: 0.01 });
  items.forEach((el) => observer.observe(el));
  document.documentElement.classList.add("reveal-ready");
  return true;
};

/* ─── Sticky Header & Accurate Active Nav Link (clears on Hero / Letter / Waitlist) ─── */
const initializeTopBar = () => {
  const header = document.getElementById("siteHeader");
  if (header) {
    const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }
  const links = [...document.querySelectorAll(".header-nav-link[href^='#']")];
  if (!links.length || !("IntersectionObserver" in window)) return Boolean(header);
  const byId = new Map(links.map((link) => [link.getAttribute("href").slice(1), link]));
  const sections = [...document.querySelectorAll("main section[id]")];
  const visible = new Set();

  const paintActive = () => {
    let activeId = null;
    for (const sec of sections) {
      if (visible.has(sec.id)) {
        activeId = byId.has(sec.id) ? sec.id : null;
        break;
      }
    }
    links.forEach((link) => {
      const on = activeId !== null && link === byId.get(activeId);
      link.classList.toggle("is-current", on);
      if (on) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
  };

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) visible.add(entry.target.id);
      else visible.delete(entry.target.id);
    });
    paintActive();
  }, { rootMargin: "-30% 0px -55% 0px" });

  sections.forEach((section) => observer.observe(section));
  return Boolean(header);
};

/* ─── Theme Toggle (Warm Light default, optional Obsidian Dark) ─── */
const initializeThemeSwitch = () => {
  const button = document.getElementById("storyThemeToggle");
  const root = document.documentElement;
  const syncThemeLogos = (dark) => {
    document.querySelectorAll("img[data-dark-src][data-light-src]").forEach((img) => {
      const want = dark ? img.dataset.darkSrc : img.dataset.lightSrc;
      if (want && img.getAttribute("src") !== want) img.setAttribute("src", want);
    });
  };
  const paint = () => {
    const dark = root.getAttribute("data-theme") === "dark";
    syncThemeLogos(dark);
    if (button) {
      button.innerHTML = dark ? SVG_ICONS.sun : SVG_ICONS.moon;
      button.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    }
  };
  button?.addEventListener("click", () => {
    const dark = root.getAttribute("data-theme") !== "dark";
    if (dark) root.setAttribute("data-theme", "dark"); else root.removeAttribute("data-theme");
    try { localStorage.setItem("msc-fresher-theme", dark ? "dark" : "light"); } catch (e) {}
    paint();
  });
  paint();
  return Boolean(button);
};

function safe(fn, label, readyKey) {
  try {
    const ok = fn();
    if (ok === true && readyKey) document.documentElement.dataset[readyKey] = "1";
    return ok === true;
  } catch (err) {
    console.error(`[fresher-page] ${label} failed:`, err);
    if (label === "reveal") {
      document.documentElement.classList.remove("js");
      document.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("is-in"));
    }
    return false;
  }
}

const bootUi = () => {
  safe(initializeLinkedInSpotlight, "linkedinSpotlight", "liReady");
  safe(initializeCarousel, "carousel", "carouselReady");
  safe(initializePortalTry, "portalTry", "portalReady");
  safe(initializePickers, "pickers", "pickersReady");
  safe(initializeTopBar, "topBar");
  safe(initializeThemeSwitch, "themeSwitch", "themeReady");
  safe(initializeReveal, "reveal");
  document.documentElement.classList.remove("ui-pending", "ui-failed");
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootUi);
} else {
  bootUi();
}
