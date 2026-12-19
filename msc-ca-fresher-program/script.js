const generateData = () => {
  const baseURL = "/assets/";

  const allAvailableStudents = [
    { name: "Vedang Sawant", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/vedangsawant/", image: baseURL + "vedang.jpg", company: "Flipkart" },
    { name: "Gaurav Jaat", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/gauravjaat/", image: baseURL + "gaurav.jpg", company: "DE Shaw" },
    { name: "Kanchan Kulhria", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/kanchankulhria/", image: baseURL + "kanchan.jpg", company: "Amazon" },
    { name: "Anisha Joshi", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/anishajoshi76/", image: baseURL + "joshi.jpg", company: "Godrej Agrovet" },
    { name: "Khushi Gandhi", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/khushi-gandhi-40a37a242/", image: baseURL + "khushi.jpg", company: "Morgan Stanley" },
    { name: "Rohit Varma", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/rohit-varma-0bb4792b8/", image: baseURL + "varma.jpg", company: "Cummins" },
    { name: "Ishaan Isham", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/ishaanisham/", image: baseURL + "ishaan.jpg", company: "UBS" },
    { name: "Simran Singh", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/simransingh-ca-aspirant/", image: baseURL + "simran.jpg", company: "Amazon" },
    { name: "Ananya Gupta", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/ananyagupta-ca", image: baseURL + "ananya.jpg", company: "Amazon" },
    { name: "Anisha Mehta", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/anisha-mehta1/", image: baseURL + "anisha_mehta.jpeg", company: "Adani" },
    { name: "Aarushi Agarwal", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/aarushi-agarwal003/", image: baseURL + "Aarushi.jpeg", company: "Mizuho Bank" },
    { name: "Vindhya Gupta", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/vindhya-gupta/", image: baseURL + "vindhya.jpeg", company: "Hindustan Times" },
    { name: "Vishal Sharma", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/vishal-sharma057/", image: baseURL + "vishal.jpeg", company: "Bajaj Finance" },
    { name: "Chery Lunia", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/cheryluniya/", image: baseURL + "Chery.jpeg", company: "Goldman Sachs" },
    { name: "Chandini Meher", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/chandini-meher/", image: baseURL + "Chandini.jpeg", company: "HDFC Bank" },
    { name: "Kirti Yadav", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/kirtiyadav07/", image: baseURL + "Kirti.jpeg", company: "DLF" },
    { name: "Raunaq Verma", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/raunaqverma17662/", image: baseURL + "Raunaq.jpeg", company: "HDFC Bank" },
    { name: "Kavin S", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/s-kavin/", image: baseURL + "Kavin.jpeg", company: "Ashok Leyland" },
    { name: "Aishwarya Lakshmi", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/aishwary0406/", image: baseURL + "aishwarye.jpeg", company: "Flipkart" },
    { name: "Shreya Jain", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/shreya-jain03/", image: baseURL + "Shreya.jpeg", company: "ONGC" },
    { name: "Sakshi Suryavanshi", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/sakshiasuryavanshi/", image: baseURL + "sakshi.jpeg", company: "ZF" },
    { name: "Deepanshu Jain", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/deepanshu-jain-23078822a/", image: baseURL + "deepanshu.jpeg", company: "Henkel" },
    { name: "Chandra Lekha", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/chandralekhauckoo", image: baseURL + "Chandra.jpeg", company: "ITC" },
    { name: "Rahul Koli", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/rahulkoli15/", image: baseURL + "koli.jpeg", company: "Morgan Stanley" },
    { name: "Anisha Shah", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/anisha-shah25/", image: baseURL + "Anisha.jpeg", company: "UBS" },
    { name: "Arbaz Jakate", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/arbaz-jakate/", image: baseURL + "Arbaz.jpeg", company: "Mondelez" },
    { name: "Monisha Agrawala", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/monisha-agrawala-/", image: baseURL + "monisha.jpeg", company: "Goldman Sachs" },
    { name: "Hari Karnati", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/hari-karnati", image: baseURL + "karnati.jpeg", company: "Amazon" },
    { name: "Devang Sinsinwar", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/devang-sinsinwar/", image: baseURL + "devang.jpeg", company: "Intel" },
    { name: "Viddhi S Mittal", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/viddhismittal/", image: baseURL + "viddhi.jpg", company: "Amazon" },
    { name: "Priya Jain", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/priyaaajain/", image: baseURL + "Priya.jpg", company: "Amazon" },
    { name: "Charu Kewalramani", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/charu-kewalramani-40a55930b/", image: baseURL + "Charu.jpg", company: "DE Shaw" },
    { name: "Pooja Kedia", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/pooja-kedia-2578a1214/", image: baseURL + "Pooja.jpg", company: "HSBC" },
    { name: "Piyu Jain", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/piyujain/", image: baseURL + "Piyu.jpg", company: "Reliance" },
    { name: "Diksha Borse", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/diksha-borse/", image: baseURL + "Diksha.jpg", company: "Amazon" },
    { name: "Dev Mundra", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/devmundra2003/", image: baseURL + "Dev.jpg", company: "UBS" },
    { name: "Anisha Nagwani", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/anisha-nagwani/", image: baseURL + "nagwani.jpg", company: "Barclays" },
    { name: "Sajal Mittal", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/sajalmittal15/", image: baseURL + "sajal.jpg", company: "PepsiCo" },
    { name: "Abhishek Puranik", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/abhishek-puranik221b/", image: baseURL + "Abhishek-Puranik.jpg", company: "BPCL" },
    { name: "NSR Varma", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/varmansr/", image: baseURL + "NSR-Varma.jpg", company: "Alivira" },
    { name: "Harsh Yadav", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/fcaharshyadav/", image: baseURL + "Harsh-Yadav.jpg", company: "Avery Dennison" },
    { name: "Nandana Krishnadas", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/nandana-krishnadas-120247318/", image: baseURL + "Nandana.jpg", company: "Amazon" },
    { name: "Muskan Chawla", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/muskan-chawla-b994152a9/", image: baseURL + "Muskan-Chawla.jpg", company: "Whitewater Advisory" },
    { name: "P Hritish Kumar", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/hritishkumar/", image: baseURL + "Hritish.jpg", company: "DLF" },
    { name: "Aakanksha Lolge", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/aakankshalolge/", image: baseURL + "Aakanksha-Lolge.jpg", company: "BPCL" },
    { name: "Harinee Selvam", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/harinee-selvam-a03416204/", image: baseURL + "Harinee-Selvam.jpg", company: "Flipkart" },
    { name: "Pratik Ulhas Naik", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/naik-pratik/", image: baseURL + "Pratik-Naik-Protiviti.jpg", company: "Protiviti" },
    { name: "Stephen DCosta", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/stephensn6/", image: baseURL + "Stephen.jpg", company: "UBS" },
    { name: "Khushi Tejani", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/khushitejani/", image: baseURL + "Khushi-Tejani-BPCL.jpg", company: "BPCL" },
    { name: "Yash Nema", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/yash-nema18/", image: baseURL + "Yash-Nema.jpg", company: "Amazon" },
    { name: "Prathmesh Randive", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/prathmesh-randive/", image: baseURL + "Prathmesh-Randive.jpg", company: "UBS" },
    { name: "Vivek Vardan", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/vivek-vardhan-9a05982a1/", image: baseURL + "Vivek-Vardhan.jpg", company: "UBS" },
    { name: "Vishal Jangid", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/vishall-jangid/", image: baseURL + "Vishal-Jangid.jpg", company: "PPG Asian Paints" },
    { name: "Swayam Atal", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/swayamatal/", image: baseURL + "Swayam-Atal.jpg", company: "Amazon" },
    { name: "Siddhant Naithani", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/siddhantnaithani999/", image: baseURL + "Siddhant-Naithani.jpg", company: "Signify" },
    { name: "Sanjana Sivakali", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/sanjanasivakali/", image: baseURL + "Sanjana-Sivakali.jpg", company: "Ashok Leyland" },
    { name: "Shiv Pratap Singh", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/shiv-pratap-singh-52b721222/", image: baseURL + "Shiv-Pratap-Singh.jpg", company: "1MG" },
    { name: "Aditi Tagalpallewar", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/aditi-tagalpallewar/", image: baseURL + "Aditi-Tagalwellakar.jpg", company: "UBS" },
    { name: "Shubham Kumar", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/shubham-kumar-ca10/", image: baseURL + "kumar.jpg", company: "Reliance" },
    { name: "Kamini Jha", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/jha-kamini/", image: baseURL + "kamini.jpg", company: "HSBC" },
    { name: "Tanya Bhojwani", course: "CA Fresher Training Program", linkedin: "https://www.linkedin.com/in/tanya-bhojwani/", image: baseURL + "bhojwani.jpg", company: "Hindalco Eternia" }
  ];

  const prioritizedStudentsOrder = [
    { name: "Vedang Sawant", company: "Flipkart" },
    { name: "Gaurav Jaat", company: "DE Shaw" },
    { name: "Kanchan Kulhria", company: "Amazon" },
    { name: "Khushi Gandhi", company: "Morgan Stanley" },
    { name: "Chery Lunia", company: "Goldman Sachs" },
    { name: "Ishaan Isham", company: "UBS" },
    { name: "Anisha Nagwani", company: "Barclays" },
    { name: "Pooja Kedia", company: "HSBC" },
    { name: "Piyu Jain", company: "Reliance" },
    { name: "Chandra Lekha", company: "ITC" },
    { name: "Anisha Joshi", company: "Godrej Agrovet" },
    { name: "Rohit Varma", company: "Cummins" },
    { name: "Simran Singh", company: "Amazon" },
    { name: "Ananya Gupta", company: "Amazon" },
    { name: "Viddhi S Mittal", company: "Amazon" },
    { name: "Priya Jain", company: "Amazon" },
    { name: "Charu Kewalramani", company: "DE Shaw" },
    { name: "Diksha Borse", company: "Amazon" },
    { name: "Dev Mundra", company: "UBS" },
    { name: "Sajal Mittal", company: "PepsiCo" },
    { name: "Shubham Kumar", company: "Reliance" },
    { name: "Kamini Jha", company: "HSBC" },
    { name: "Tanya Bhojwani", company: "Hindalco Eternia" }
  ];

  const students = [];
  const addedKeys = new Set();

  prioritizedStudentsOrder.forEach((p) => {
    const found = allAvailableStudents.find(
      (s) => s.name.toLowerCase() === p.name.toLowerCase() && s.company === p.company
    );
    if (found) {
      const key = found.name + "|" + found.company;
      if (!addedKeys.has(key)) {
        students.push(found);
        addedKeys.add(key);
      }
    }
  });

  allAvailableStudents.forEach((student) => {
    const key = student.name + "|" + student.company;
    if (!addedKeys.has(key)) {
      students.push(student);
      addedKeys.add(key);
    }
  });

  return { students };
};

const getCompanyLogoSVG = (company) => {
  if (!company) return `<span class="company-fallback-badge">Top Firm</span>`;
  const comp = company.toLowerCase().trim();

  const officialLogos = {
    "de shaw": "/assets/company-logos/deshaw.svg",
    deshaw: "/assets/company-logos/deshaw.svg",
    amazon: "/assets/company-logos/amazon.svg",
    "morgan stanley": "/assets/company-logos/morgan_stanley.svg",
    flipkart: "/assets/company-logos/flipkart.svg",
    ubs: "/assets/company-logos/ubs.svg",
    goldman: "/assets/company-logos/goldman_sachs.svg",
    sachs: "/assets/company-logos/goldman_sachs.svg",
    hdfc: "/assets/company-logos/hdfc.svg",
    hsbc: "/assets/company-logos/hsbc.svg",
    reliance: "/assets/company-logos/reliance.svg",
    barclays: "/assets/company-logos/barclays.svg",
    "aditya birla": "/assets/company-logos/aditya_birla.svg",
    itc: "/assets/company-logos/itc.svg",
    kotak: "/assets/company-logos/kotak.svg",
    cipla: "/assets/company-logos/cipla.svg",
    ey: "/assets/company-logos/ey.svg",
    deloitte: "/assets/company-logos/deloitte.svg",
    kpmg: "/assets/company-logos/kpmg.svg",
    pwc: "/assets/company-logos/pwc.svg",
    "grant thornton": "/assets/company-logos/grant_thornton.svg",
    bdo: "/assets/company-logos/bdo.svg"
  };

  for (const [key, src] of Object.entries(officialLogos)) {
    if (comp.includes(key)) {
      return `<img src="${src}" alt="${company}" class="company-logo-svg" style="height:20px; max-height:20px; max-width:104px; object-fit:contain; display:block;" loading="lazy">`;
    }
  }

  if (comp.includes("pepsico") || comp.includes("pepsi")) {
    return `<svg viewBox="0 0 85 26" class="company-logo-svg" style="height:20px;" fill="none"><text x="2" y="18" font-family="'Plus Jakarta Sans', sans-serif" font-size="14" font-weight="800" fill="#004B93">PEPSICO</text></svg>`;
  }
  if (comp.includes("bpcl")) {
    return `<svg viewBox="0 0 75 26" class="company-logo-svg" style="height:20px;" fill="none"><circle cx="10" cy="13" r="8" fill="#FFCC00"/><circle cx="10" cy="13" r="4" fill="#003399"/><text x="24" y="18" font-family="'Plus Jakarta Sans', sans-serif" font-size="14" font-weight="800" fill="#003399">BPCL</text></svg>`;
  }
  if (comp.includes("dlf")) {
    return `<svg viewBox="0 0 65 26" class="company-logo-svg" style="height:20px;" fill="none"><text x="2" y="18" font-family="'Plus Jakarta Sans', sans-serif" font-size="16" font-weight="800" fill="#003399">DLF</text></svg>`;
  }
  if (comp.includes("godrej")) {
    return `<svg viewBox="0 0 96 26" class="company-logo-svg" style="height:20px;" fill="none"><text x="2" y="18" font-family="Georgia, serif" font-style="italic" font-size="17" font-weight="700" fill="#0D9488">Godrej</text><text x="56" y="18" font-family="'Plus Jakarta Sans', sans-serif" font-size="9.5" font-weight="700" fill="#64748B">Agrovet</text></svg>`;
  }
  if (comp.includes("cummins")) {
    return `<svg viewBox="0 0 82 26" class="company-logo-svg" style="height:20px;" fill="none"><rect x="2" y="4" width="16" height="16" fill="#D32F2F" rx="3"/><text x="6" y="16" font-family="'Plus Jakarta Sans', sans-serif" font-size="11.5" font-weight="800" fill="#fff">C</text><text x="23" y="17" font-family="'Plus Jakarta Sans', sans-serif" font-size="13" font-weight="800" fill="#0B1324">Cummins</text></svg>`;
  }

  return `<span class="company-fallback-badge" style="font-weight:700; color:#0B1324; font-size:12.5px;">${company}</span>`;
};

const initializeCarousel = () => {
  const { students } = generateData();
  const carousel = document.getElementById("studentCarousel");
  const carouselContainer = document.getElementById("studentCarouselContainer");
  if (!carousel) return;

  carousel.innerHTML = "";

  students.forEach((student) => {
    if (!student.image) return;
    const card = document.createElement("div");
    card.className = "student-card";
    card.innerHTML = `
      <div class="student-avatar-ring">
        <img src="${student.image}" alt="${student.name}" loading="lazy" decoding="async" onerror="this.onerror=null; this.src='/assets/icon-70x70.png';" />
      </div>
      <h3 class="student-name" title="${student.name}">${student.name}</h3>
      <div class="student-firm-label">Placed at</div>
      <div class="student-company-logo">${getCompanyLogoSVG(student.company)}</div>
      ${
        student.linkedin && student.linkedin !== "N/A"
          ? `<a href="${student.linkedin}" class="linkedin-pill-btn" target="_blank" rel="noopener noreferrer">
              <svg viewBox="0 0 24 24" style="width:13px; height:13px; fill:currentColor; flex-shrink:0;" aria-hidden="true">
                <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/>
              </svg>
              <span>LinkedIn</span>
            </a>`
          : ""
      }
    `;
    carousel.appendChild(card);
  });

  const originalCards = [...carousel.children];
  originalCards.forEach((card) => {
    const clone = card.cloneNode(true);
    clone.setAttribute("aria-hidden", "true");
    carousel.appendChild(clone);
  });

  let halfLength = carousel.scrollWidth / 2 || 2000;
  const updateHalfLength = () => { halfLength = carousel.scrollWidth / 2 || 2000; };
  window.addEventListener("resize", updateHalfLength);
  setTimeout(updateHalfLength, 150);

  let position = 0;
  const speed = 0.72;
  let animationId = null;
  let lastTime = 0;
  let onScreen = true;
  let isPaused = false;
  let dragging = false;
  let startX = 0;
  let dragStartPosition = 0;

  const prefersReducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const prevBtn = document.getElementById("studentCarouselPrev");
  const nextBtn = document.getElementById("studentCarouselNext");

  if (prevBtn) {
    prevBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      position += 260;
      if (position > 0) position = -halfLength;
      carousel.style.transform = `translateX(${position}px)`;
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      position -= 260;
      if (Math.abs(position) >= halfLength) position = 0;
      carousel.style.transform = `translateX(${position}px)`;
    });
  }

  if (carouselContainer) {
    carouselContainer.addEventListener("mouseenter", () => { isPaused = true; });
    carouselContainer.addEventListener("mouseleave", () => { isPaused = false; });
  }

  function animate(currentTime) {
    if (!onScreen || prefersReducedMotion) {
      animationId = null;
      return;
    }
    if (!lastTime) lastTime = currentTime;
    const delta = Math.min(currentTime - lastTime, 64);
    if (!isPaused && !dragging) {
      position -= speed * (delta / 16);
      if (Math.abs(position) >= halfLength) position = 0;
      carousel.style.transform = `translateX(${position}px)`;
    }
    lastTime = currentTime;
    animationId = requestAnimationFrame(animate);
  }

  if ("IntersectionObserver" in window && carouselContainer) {
    new IntersectionObserver((entries) => {
      onScreen = entries[0].isIntersecting;
      if (onScreen && !dragging && !prefersReducedMotion && animationId === null) {
        lastTime = 0;
        animationId = requestAnimationFrame(animate);
      }
    }).observe(carouselContainer);
  }

  carousel.addEventListener("touchstart", (e) => {
    dragging = true;
    isPaused = true;
    startX = e.touches[0].pageX;
    dragStartPosition = position;
  }, { passive: true });

  carousel.addEventListener("touchmove", (e) => {
    if (!dragging) return;
    const walk = (e.touches[0].pageX - startX) * 1.15;
    position = dragStartPosition + walk;
    if (position > 0) position = -halfLength;
    if (Math.abs(position) >= halfLength) position = 0;
    carousel.style.transform = `translateX(${position}px)`;
  }, { passive: true });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    isPaused = false;
    lastTime = 0;
    if (onScreen && !prefersReducedMotion && animationId === null) {
      animationId = requestAnimationFrame(animate);
    }
  };

  carousel.addEventListener("touchend", endDrag);
  carousel.addEventListener("touchcancel", endDrag);

  if (!prefersReducedMotion) animationId = requestAnimationFrame(animate);
};

const initializeDilemmas = () => {
  const items = Array.from(document.querySelectorAll(".dilemma-item"));
  if (!items.length) return;
  items.forEach((item) => {
    const trigger = item.querySelector(".dilemma-trigger");
    if (!trigger) return;
    trigger.addEventListener("click", () => {
      const wasActive = item.classList.contains("is-active");
      items.forEach((el) => {
        el.classList.remove("is-active");
        const btn = el.querySelector(".dilemma-trigger");
        if (btn) btn.setAttribute("aria-expanded", "false");
      });
      if (!wasActive) {
        item.classList.add("is-active");
        trigger.setAttribute("aria-expanded", "true");
      }
    });
  });
};

const initializeJourneyExplorer = () => {
  const explorer = document.getElementById("journeyExplorer");
  if (!explorer) return;
  const tabs = Array.from(explorer.querySelectorAll(".journey-tab"));
  const panels = Array.from(explorer.querySelectorAll(".journey-day-panel"));
  const toggleAllBtn = document.getElementById("toggleAllDaysBtn");
  // Phones and tablets show the ten days as one list that opens a day at a time (Aniket, 19 Dec 2026)
  const compact = window.matchMedia("(max-width: 1024px)");
  let activeIndex = 0;

  const selectDay = (index, scrollTab = false) => {
    const bounded = Math.max(0, Math.min(index, panels.length - 1));
    activeIndex = bounded;
    tabs.forEach((tab, i) => {
      const selected = i === bounded;
      tab.classList.toggle("is-active", selected);
      tab.classList.toggle("is-done", i < bounded);
      tab.setAttribute(compact.matches ? "aria-expanded" : "aria-selected", String(selected));
    });
    panels.forEach((panel, i) => panel.classList.toggle("is-active", i === bounded));

    // Bring the opened day's header up under the app header if it is off screen or low on it
    if (scrollTab && compact.matches && tabs[bounded]) {
      requestAnimationFrame(() => {
        const header = document.querySelector(".app-header");
        const headerBottom = header ? header.getBoundingClientRect().bottom : 72;
        const top = tabs[bounded].getBoundingClientRect().top;
        if (top < headerBottom + 4 || top > window.innerHeight * 0.6) {
          tabs[bounded].scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }
  };

  const closeAll = () => {
    activeIndex = -1;
    tabs.forEach((tab) => {
      tab.classList.remove("is-active", "is-done");
      tab.setAttribute("aria-expanded", "false");
    });
    panels.forEach((panel) => panel.classList.remove("is-active"));
  };

  const showFocusLabel = () => {
    if (!toggleAllBtn) return;
    toggleAllBtn.setAttribute("aria-pressed", "false");
    toggleAllBtn.innerHTML = '<i class="fas fa-layer-group"></i><span>View all 10 days</span>';
  };

  // Phones and tablets: each day's content sits right after its own header in the page, so a screen reader hears
  // them in order, and the days are plain expand/collapse buttons. Wider screens: a tab list with one panel area.
  const rail = explorer.querySelector(".journey-rail");
  const stage = explorer.querySelector(".journey-stage");
  tabs.forEach((tab, i) => {
    const panel = panels[i];
    if (!panel) return;
    if (!tab.id) tab.id = `journeyTab${i}`;
    if (!panel.id) panel.id = `journeyDay${i}`;
    tab.setAttribute("aria-controls", panel.id);
    panel.setAttribute("aria-labelledby", tab.id);
  });
  const arrange = () => {
    const list = compact.matches;
    explorer.classList.toggle("is-list", list);
    if (list) {
      // "View all 10 days" is hidden in the list, so never leave the list stuck in that view (a tablet turned to portrait)
      explorer.classList.remove("is-all-open");
      showFocusLabel();
      if (rail) rail.removeAttribute("role");
      tabs.forEach((tab, i) => {
        tab.removeAttribute("role");
        tab.removeAttribute("aria-selected");
        tab.setAttribute("aria-expanded", String(i === activeIndex));
        if (panels[i]) {
          panels[i].setAttribute("role", "region");
          tab.after(panels[i]);
        }
      });
    } else {
      if (rail) rail.setAttribute("role", "tablist");
      tabs.forEach((tab, i) => {
        tab.setAttribute("role", "tab");
        tab.removeAttribute("aria-expanded");
        tab.setAttribute("aria-selected", String(i === activeIndex));
      });
      panels.forEach((panel) => {
        panel.setAttribute("role", "tabpanel");
        if (stage) stage.appendChild(panel);
      });
      // The wide layout always shows one day, even if every day was closed in the list
      if (activeIndex < 0) selectDay(0, false);
    }
  };

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => {
      if (explorer.classList.contains("is-all-open")) {
        explorer.classList.remove("is-all-open");
        showFocusLabel();
      }
      // In the list, a second tap on the open day closes it, like any dropdown
      if (compact.matches && i === activeIndex) {
        closeAll();
        return;
      }
      selectDay(i, true);
    });
  });

  explorer.querySelectorAll("[data-day-step]").forEach((btn) => {
    btn.addEventListener("click", () => selectDay(Math.max(0, activeIndex) + (Number(btn.getAttribute("data-day-step")) || 0), true));
  });


  if (toggleAllBtn) {
    toggleAllBtn.addEventListener("click", () => {
      const nowOpen = explorer.classList.toggle("is-all-open");
      toggleAllBtn.setAttribute("aria-pressed", String(nowOpen));
      toggleAllBtn.innerHTML = nowOpen
        ? '<i class="fas fa-columns"></i><span>Focus day by day</span>'
        : '<i class="fas fa-layer-group"></i><span>View all 10 days</span>';
    });
  }

  arrange();
  if (compact.addEventListener) compact.addEventListener("change", arrange);
  else if (compact.addListener) compact.addListener(arrange);
  selectDay(0, false);
};

// The letter on phones and tablets: page 1 shows, "Read the full note" opens the rest in place (Aniket, 19 Dec 2026)
const initializeLetter = () => {
  const section = document.getElementById("the-note");
  const btn = section && section.querySelector(".letter-next");
  if (!btn) return;
  btn.addEventListener("click", () => {
    section.classList.add("is-letter-open");
    btn.setAttribute("aria-expanded", "true");
    // The button hides once the note is open, so move focus to the newly shown page
    const next = section.querySelector('[data-letter-page="1"]');
    if (next) {
      next.setAttribute("tabindex", "-1");
      next.focus({ preventScroll: true });
    }
  });
};

/* ─── INSIDE THE LMS: APP WINDOW ───
   Wide screens: one tool is always chosen and shown in the right pane.
   Phones and tablets: each tool opens in place; a second tap closes it. */
const initializeLmsWindow = () => {
  const win = document.querySelector(".lms-window");
  if (!win) return;
  const cats = Array.from(win.querySelectorAll(".lms-cat"));
  const tools = Array.from(win.querySelectorAll(".lms-tool"));
  const detail = win.querySelector(".lms-detail");
  if (!tools.length) return;

  const wide = window.matchMedia("(min-width: 1025px)");
  if (detail && !detail.id) detail.id = "lmsDetail";

  const make = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  };

  const renderDetail = (tool) => {
    if (!detail) return;
    detail.textContent = "";
    if (!tool) return;
    const icon = tool.querySelector(".lms-tool-icon");
    const name = tool.querySelector(".lms-tool-name");
    const desc = tool.querySelector(".lms-tool-desc");
    const dayLabel = tool.querySelector(".lms-tool-day");
    const day = tool.getAttribute("data-day") || "";
    const allDays = day === "all";
    const dayNum = parseInt(day, 10);

    if (icon) {
      const iconCopy = icon.cloneNode(true);
      iconCopy.setAttribute("aria-hidden", "true");
      detail.appendChild(iconCopy);
    }
    detail.appendChild(make("span", "lms-detail-day", dayLabel ? dayLabel.textContent : ""));
    detail.appendChild(make("h3", "lms-detail-name", name ? name.textContent : ""));
    detail.appendChild(make("p", "lms-detail-desc", desc ? desc.textContent : ""));

    const track = make("div", "lms-track");
    track.appendChild(make("span", "", allDays
      ? "Open on every day of the 10-day roadmap"
      : "Opens on Day " + dayNum + " of the 10-day roadmap"));
    const bars = make("div", "lms-track-bars");
    bars.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 10; i += 1) {
      bars.appendChild(make("span", allDays || i === dayNum ? "is-on" : ""));
    }
    track.appendChild(bars);
    detail.appendChild(track);
  };

  const sync = () => {
    const isWide = wide.matches;
    tools.forEach((tool) => {
      const btn = tool.querySelector(".lms-tool-btn");
      const desc = tool.querySelector(".lms-tool-desc");
      if (!btn) return;
      const on = tool.classList.contains("is-selected");
      if (isWide) {
        btn.removeAttribute("aria-expanded");
        btn.setAttribute("aria-pressed", String(on));
        if (detail) btn.setAttribute("aria-controls", detail.id);
      } else {
        btn.removeAttribute("aria-pressed");
        btn.setAttribute("aria-expanded", String(on));
        if (desc && desc.id) btn.setAttribute("aria-controls", desc.id);
      }
    });
    renderDetail(isWide ? tools.find((t) => t.classList.contains("is-selected")) : null);
  };

  const select = (tool) => {
    tools.forEach((t) => t.classList.toggle("is-selected", t === tool));
    sync();
  };

  const firstVisible = () => tools.find((t) => !t.classList.contains("is-hidden")) || null;

  // Wide screens always show a chosen tool
  const ensureSelection = () => {
    const current = tools.find((t) => t.classList.contains("is-selected"));
    if (wide.matches && (!current || current.classList.contains("is-hidden"))) {
      select(firstVisible());
    } else if (current && current.classList.contains("is-hidden")) {
      select(null);
    } else {
      sync();
    }
  };

  tools.forEach((tool) => {
    const btn = tool.querySelector(".lms-tool-btn");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const on = tool.classList.contains("is-selected");
      if (on && !wide.matches) select(null);
      else if (!on) select(tool);
    });
  });

  cats.forEach((cat) => {
    cat.addEventListener("click", () => {
      const filter = cat.getAttribute("data-filter") || "all";
      cats.forEach((c) => {
        const active = c === cat;
        c.classList.toggle("is-active", active);
        c.setAttribute("aria-pressed", String(active));
      });
      tools.forEach((tool) => {
        const match = filter === "all" || tool.getAttribute("data-category") === filter;
        tool.classList.toggle("is-hidden", !match);
      });
      ensureSelection();
    });
  });

  if (wide.addEventListener) wide.addEventListener("change", ensureSelection);
  else if (wide.addListener) wide.addListener(ensureSelection);
  ensureSelection();
};

/* ─── FAQ (Aniket, 19 Dec 2026) ───
   Wide screens: the questions are a list and the chosen answer shows in a card beside it, one always chosen.
   Phones and tablets: the same items open and close in place, as an accordion. */
const initializeFaq = () => {
  const items = Array.from(document.querySelectorAll(".faq-item"));
  if (!items.length) return;
  const layout = document.querySelector(".faq-layout");
  const reader = document.getElementById("faqReader");
  const body = reader ? reader.querySelector(".faq-reader-body") : null;
  const wide = window.matchMedia("(min-width: 1025px)");
  const pad = (n) => String(n).padStart(2, "0");
  let current = Math.max(0, items.findIndex((item) => item.classList.contains("is-open")));

  const readerOn = () => Boolean(layout && body && wide.matches);

  const render = (animate) => {
    const item = items[current];
    const question = item.querySelector(".faq-q");
    const answer = item.querySelector(".faq-answer");
    const num = document.createElement("p");
    num.className = "faq-reader-num";
    num.textContent = `Question ${pad(current + 1)} of ${pad(items.length)}`;
    const heading = document.createElement("h3");
    heading.className = "faq-reader-q";
    heading.textContent = question ? question.textContent.trim() : "";
    const text = document.createElement("div");
    text.className = "faq-reader-answer";
    if (answer) Array.from(answer.childNodes).forEach((node) => text.appendChild(node.cloneNode(true)));
    body.replaceChildren(num, heading, text);
    body.scrollTop = 0;
    if (animate) {
      body.classList.remove("is-changing");
      void body.offsetWidth;
      body.classList.add("is-changing");
    }
  };

  const sync = () => {
    const on = readerOn();
    if (layout) layout.classList.toggle("has-reader", on);
    items.forEach((item, i) => {
      const btn = item.querySelector(".faq-trigger");
      const answer = item.querySelector(".faq-answer");
      if (!btn) return;
      item.classList.toggle("is-current", on && i === current);
      if (on) {
        btn.removeAttribute("aria-expanded");
        btn.setAttribute("aria-pressed", String(i === current));
        btn.setAttribute("aria-controls", "faqReader");
      } else {
        btn.removeAttribute("aria-pressed");
        btn.setAttribute("aria-expanded", String(item.classList.contains("is-open")));
        if (answer && answer.id) btn.setAttribute("aria-controls", answer.id);
      }
    });
  };

  const select = (index) => {
    current = (index + items.length) % items.length;
    render(true);
    sync();
  };

  items.forEach((item, i) => {
    const btn = item.querySelector(".faq-trigger");
    if (!btn) return;
    btn.addEventListener("click", () => {
      if (readerOn()) {
        if (i !== current) select(i);
        return;
      }
      const isOpen = item.classList.toggle("is-open");
      btn.setAttribute("aria-expanded", String(isOpen));
    });
  });

  if (reader) {
    reader.querySelectorAll(".faq-step").forEach((btn) => {
      btn.addEventListener("click", () => select(current + Number(btn.dataset.step || 1)));
    });
  }

  const onChange = () => {
    if (readerOn()) render(false);
    sync();
  };
  if (wide.addEventListener) wide.addEventListener("change", onChange);
  else if (wide.addListener) wide.addListener(onChange);
  if (body) render(false);
  sync();
};

const initializeReadingChrome = () => {
  const progressBar = document.getElementById("readingProgressBar");
  const update = () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    if (progressBar && docHeight > 0) {
      progressBar.style.width = Math.max(0, Math.min(100, (scrollTop / docHeight) * 100)).toFixed(1) + "%";
    }
  };
  window.addEventListener("scroll", () => requestAnimationFrame(update), { passive: true });
  update();
};

function safe(fn, label) {
  try { fn(); } catch (err) { console.error(`[fresher-mobile] ${label} failed:`, err); }
}

document.addEventListener("DOMContentLoaded", () => {
  safe(initializeReadingChrome, "readingChrome");
  safe(initializeDilemmas, "dilemmas");
  safe(initializeCarousel, "carousel");
  safe(initializeJourneyExplorer, "journeyExplorer");
  safe(initializeLetter, "letter");
  safe(initializeLmsWindow, "lmsWindow");
  safe(initializeFaq, "faq");
});
