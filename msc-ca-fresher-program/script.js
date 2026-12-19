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
      return `<img src="${src}" alt="${company}" class="company-logo-svg" style="height:22px; max-height:22px; max-width:110px; object-fit:contain; display:block;" loading="lazy">`;
    }
  }

  if (comp.includes("pepsico") || comp.includes("pepsi")) {
    return `<svg viewBox="0 0 85 26" class="company-logo-svg" style="height:22px;" fill="none"><text x="2" y="18" font-family="'Plus Jakarta Sans', sans-serif" font-size="14" font-weight="800" fill="#004B93">PEPSICO</text></svg>`;
  }
  if (comp.includes("bpcl")) {
    return `<svg viewBox="0 0 75 26" class="company-logo-svg" style="height:22px;" fill="none"><circle cx="10" cy="13" r="8" fill="#FFCC00"/><circle cx="10" cy="13" r="4" fill="#003399"/><text x="24" y="18" font-family="'Plus Jakarta Sans', sans-serif" font-size="14" font-weight="800" fill="#003399">BPCL</text></svg>`;
  }
  if (comp.includes("dlf")) {
    return `<svg viewBox="0 0 65 26" class="company-logo-svg" style="height:22px;" fill="none"><text x="2" y="18" font-family="'Plus Jakarta Sans', sans-serif" font-size="16" font-weight="800" fill="#003399">DLF</text></svg>`;
  }
  if (comp.includes("godrej")) {
    return `<svg viewBox="0 0 96 26" class="company-logo-svg" style="height:22px;" fill="none"><text x="2" y="18" font-family="Georgia, serif" font-style="italic" font-size="17" font-weight="700" fill="#0D9488">Godrej</text><text x="56" y="18" font-family="'Plus Jakarta Sans', sans-serif" font-size="9.5" font-weight="700" fill="#64748B">Agrovet</text></svg>`;
  }
  if (comp.includes("cummins")) {
    return `<svg viewBox="0 0 82 26" class="company-logo-svg" style="height:22px;" fill="none"><rect x="2" y="4" width="16" height="16" fill="#D32F2F" rx="3"/><text x="6" y="16" font-family="'Plus Jakarta Sans', sans-serif" font-size="11.5" font-weight="800" fill="#fff">C</text><text x="23" y="17" font-family="'Plus Jakarta Sans', sans-serif" font-size="13" font-weight="800" fill="#0B1324">Cummins</text></svg>`;
  }

  return `<span class="company-fallback-badge" style="font-weight:700; color:#0B1324; font-size:13px;">${company}</span>`;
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

  // Duplicate cards for continuous loop
  const originalCards = [...carousel.children];
  originalCards.forEach((card) => {
    const clone = card.cloneNode(true);
    clone.setAttribute("aria-hidden", "true");
    carousel.appendChild(clone);
  });

  let halfLength = carousel.scrollWidth / 2 || 2000;
  const updateHalfLength = () => {
    halfLength = carousel.scrollWidth / 2 || 2000;
  };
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
      const step = window.innerWidth <= 768 ? 216 : 244;
      position += step * 1.5;
      if (position > 0) position = -halfLength;
      carousel.style.transform = `translateX(${position}px)`;
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const step = window.innerWidth <= 768 ? 216 : 244;
      position -= step * 1.5;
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

  carousel.addEventListener("mousedown", (e) => {
    if (e.target.closest("a")) return;
    dragging = true;
    startX = e.pageX;
    dragStartPosition = position;
    carousel.style.cursor = "grabbing";
  });

  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const walk = (e.pageX - startX) * 1.15;
    position = dragStartPosition + walk;
    if (position > 0) position = -halfLength;
    if (Math.abs(position) >= halfLength) position = 0;
    carousel.style.transform = `translateX(${position}px)`;
  });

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
    carousel.style.cursor = "grab";
    lastTime = 0;
    if (onScreen && !prefersReducedMotion && animationId === null) {
      animationId = requestAnimationFrame(animate);
    }
  };

  window.addEventListener("mouseup", endDrag);
  carousel.addEventListener("touchend", endDrag);
  carousel.addEventListener("touchcancel", endDrag);

  if (!prefersReducedMotion) {
    animationId = requestAnimationFrame(animate);
  }
};

/* ─── INTERACTIVE DILEMMA → PADAM'S DIRECT REPLY ─── */
const initializeDilemmas = () => {
  const items = Array.from(document.querySelectorAll(".dilemma-item"));
  if (!items.length) return;

  items.forEach((item) => {
    const trigger = item.querySelector(".dilemma-trigger");
    if (!trigger) return;

    trigger.addEventListener("click", () => {
      const wasActive = item.classList.contains("is-active");
      // On desktop the open answer fills the card on the right, so one answer always stays open (Aniket, 19 Dec 2026)
      if (wasActive && window.matchMedia("(min-width: 1025px) and (min-height: 640px)").matches) return;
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

  // Closing every question on a tablet and then turning it to landscape would leave the desktop answer card empty
  const wide = window.matchMedia("(min-width: 1025px) and (min-height: 640px)");
  const keepOneOpen = () => {
    if (!wide.matches || items.some((el) => el.classList.contains("is-active"))) return;
    items[0].classList.add("is-active");
    const btn = items[0].querySelector(".dilemma-trigger");
    if (btn) btn.setAttribute("aria-expanded", "true");
  };
  if (wide.addEventListener) wide.addEventListener("change", keepOneOpen);
  else if (wide.addListener) wide.addListener(keepOneOpen);
};

/* ─── INTERACTIVE 10-DAY JOURNEY EXPLORER ─── */
const initializeJourneyExplorer = () => {
  const explorer = document.getElementById("journeyExplorer");
  if (!explorer) return;

  const tabs = Array.from(explorer.querySelectorAll(".journey-tab"));
  const panels = Array.from(explorer.querySelectorAll(".journey-day-panel"));
  const toggleAllBtn = document.getElementById("toggleAllDaysBtn");
  const compact = window.matchMedia("(max-width: 1024px)");

  let activeIndex = 0;

  const selectDay = (index, scrollTabIntoView = false) => {
    const bounded = Math.max(0, Math.min(index, panels.length - 1));
    activeIndex = bounded;

    tabs.forEach((tab, i) => {
      const selected = i === bounded;
      tab.classList.toggle("is-active", selected);
      tab.classList.toggle("is-done", i < bounded);
      tab.setAttribute(compact.matches ? "aria-expanded" : "aria-selected", String(selected));
    });

    panels.forEach((panel, i) => {
      panel.classList.toggle("is-active", i === bounded);
    });

    // Desktop timeline: the line fills up to the chosen day (Aniket, 19 Dec 2026)
    explorer.style.setProperty("--journey-progress", String(bounded / Math.max(1, panels.length - 1)));

    // Phones and tablets show the days as a list that opens one day at a time: bring the opened day's header into view
    if (scrollTabIntoView && compact.matches && tabs[bounded]) {
      requestAnimationFrame(() => {
        const top = tabs[bounded].getBoundingClientRect().top;
        if (top < 72 || top > window.innerHeight * 0.6) tabs[bounded].scrollIntoView({ behavior: "smooth", block: "start" });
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
      explorer.classList.remove("is-all-open");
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
        if (toggleAllBtn) {
          toggleAllBtn.setAttribute("aria-pressed", "false");
          toggleAllBtn.innerHTML = '<i class="fas fa-layer-group"></i><span>View all 10 days</span>';
        }
      }
      // On phones and tablets a second tap on the open day closes it, like any dropdown
      if (compact.matches && i === activeIndex) {
        closeAll();
        return;
      }
      selectDay(i, true);
    });
  });

  explorer.querySelectorAll("[data-day-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const delta = Number(btn.getAttribute("data-day-step")) || 0;
      selectDay(Math.max(0, activeIndex) + delta, true);
    });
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

/* ─── READING PROGRESS & HEADER POLISH ─── */
const initializeReadingChrome = () => {
  const progressBar = document.getElementById("readingProgressBar");
  const header = document.querySelector(".site-header");

  const update = () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    if (progressBar && docHeight > 0) {
      const pct = Math.max(0, Math.min(100, (scrollTop / docHeight) * 100));
      progressBar.style.width = pct.toFixed(1) + "%";
    }
    if (header) {
      header.classList.toggle("is-scrolled", scrollTop > 14);
    }
  };

  window.addEventListener("scroll", () => requestAnimationFrame(update), { passive: true });
  update();
};

// Section dock (Aniket, 19 Dec 2026): a pill glides under the tab of the section on screen. A section with no tab of
// its own (Confusion -> Clarity, Who it's for...) keeps the tab before it lit; the hero lights none.
function initializeDockNav() {
  const nav = document.querySelector(".section-dock .header-nav");
  if (!nav) return;
  const links = Array.from(nav.querySelectorAll('.header-nav-link[href^="#"]'));
  const targets = links.map((link) => document.getElementById(link.getAttribute("href").slice(1)));
  if (!links.length) return;
  const sections = Array.from(document.querySelectorAll("main > section[id]"));
  const indicator = document.createElement("span");
  indicator.className = "nav-indicator";
  indicator.setAttribute("aria-hidden", "true");
  nav.insertBefore(indicator, nav.firstChild);

  let current = null;
  const move = (link) => {
    if (!link) {
      indicator.classList.remove("is-on");
      return;
    }
    indicator.style.width = `${link.offsetWidth}px`;
    indicator.style.transform = `translateX(${link.offsetLeft}px)`;
    indicator.classList.add("is-on");
  };
  const update = () => {
    const line = window.innerHeight * 0.4;
    let link = null;
    for (const section of sections) {
      if (section.getBoundingClientRect().top > line) break;
      const i = targets.indexOf(section);
      if (i >= 0) link = links[i];
      else if (section.id === "hero") link = null;
    }
    if (link !== current) {
      links.forEach((l) => {
        l.classList.toggle("active", l === link);
        if (l === link) l.setAttribute("aria-current", "true");
        else l.removeAttribute("aria-current");
      });
      current = link;
    }
    move(link);
  };
  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      update();
    });
  };
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("resize", queue);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(queue);
  update();
}

// Desktop (Aniket, 19 Dec 2026): the bottom bar's price and Notify Me move into the section dock, beside the tabs.
// The node itself moves, so its Notify Me listeners and enrolled-state swaps stay attached. Below 1025px it goes
// back to the bottom of the page.
function initializeHeaderCta() {
  const cta = document.getElementById("cta-footer");
  const dock = document.getElementById("sectionDock");
  if (!cta || !dock || !window.matchMedia) return;
  const home = cta.parentNode, next = cta.nextSibling;
  const desktop = window.matchMedia("(min-width: 1025px)");
  const place = () => {
    const inHeader = desktop.matches;
    if (inHeader && cta.parentNode !== dock) dock.appendChild(cta);
    if (!inHeader && cta.parentNode !== home) home.insertBefore(cta, next);
    cta.classList.toggle("fixed-cta--header", inHeader);
    document.documentElement.classList.toggle("cta-in-header", inHeader);
  };
  place();
  if (desktop.addEventListener) desktop.addEventListener("change", place);
  else if (desktop.addListener) desktop.addListener(place);
}

// Screen-by-screen scrolling (Aniket, 19 Dec 2026). The browser's own scroll-snap jumps between screens too quickly
// and its speed can't be set, so on desktop the page does the moving itself: one wheel step, trackpad swipe or key
// press glides to the next screen with an ease-in-out over about a second. Dock links and "Read My Note" glide the
// same way. With reduced motion, or below the desktop size, the CSS scroll-snap stays in charge.
let pageScrollTo = null;

function initializePager() {
  if (!window.matchMedia || !window.requestAnimationFrame) return;
  const root = document.documentElement;
  const desktop = window.matchMedia("(min-width: 1025px) and (min-height: 640px)");
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const on = () => desktop.matches && !calm.matches;

  let raf = 0;
  let animating = false;
  let lastWheel = 0;

  const maxY = () => Math.max(0, root.scrollHeight - window.innerHeight);

  // Every place a screen starts: sections and the letter's page points (scroll-snap-align: start), the footer (end).
  const stops = () => {
    const ys = [0, maxY()];
    document.querySelectorAll("main > section, .note-snap, .page-footer").forEach((el) => {
      const align = getComputedStyle(el).scrollSnapAlign || "";
      if (!align || align === "none") return;
      const box = el.getBoundingClientRect();
      const y = align.indexOf("end") === 0 ? box.bottom + window.scrollY - window.innerHeight : box.top + window.scrollY;
      ys.push(Math.min(maxY(), Math.max(0, Math.round(y))));
    });
    return Array.from(new Set(ys)).sort((a, b) => a - b);
  };

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  const glide = (target) => {
    const start = window.scrollY;
    const end = Math.min(maxY(), Math.max(0, Math.round(target)));
    const distance = end - start;
    cancelAnimationFrame(raf);
    if (Math.abs(distance) < 2) return;
    const screens = Math.abs(distance) / window.innerHeight;
    const duration = Math.min(1500, 900 + Math.max(0, screens - 1) * 120);
    const t0 = performance.now();
    animating = true;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / duration);
      window.scrollTo({ top: start + distance * ease(t), behavior: "instant" });
      if (t < 1) raf = requestAnimationFrame(step);
      else animating = false;
    };
    raf = requestAnimationFrame(step);
  };

  // One screen up or down. A screen taller than the window is read in steps of most of a window, the last step
  // ending flush with its bottom, so nothing is skipped however little it overflows.
  const go = (dir) => {
    const y = window.scrollY;
    const list = stops();
    const vh = window.innerHeight;
    if (dir > 0) {
      const next = list.find((s) => s > y + 4);
      if (next === undefined) return;
      glide(next - y > vh + 4 ? Math.min(y + vh * 0.85, next - vh) : next);
    } else {
      const prev = list.filter((s) => s < y - 4).pop();
      if (prev === undefined) return;
      glide(y - prev > vh + 4 ? Math.max(y - vh * 0.85, prev) : prev);
    }
  };

  const menuOpen = () => {
    const menu = document.getElementById("expandedMenu");
    return !!(menu && menu.classList.contains("active"));
  };
  // A reader who has pinch-zoomed in pans freely
  const zoomed = () => !!(window.visualViewport && window.visualViewport.scale > 1.01);

  // Something that scrolls on its own (the side menu, a long list) keeps its normal wheel.
  const scrollsItself = (el, dy) => {
    for (let n = el; n && n !== document.body && n !== root; n = n.parentElement) {
      const oy = getComputedStyle(n).overflowY;
      if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) {
        if (dy > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0) return true;
      }
    }
    return false;
  };

  window.addEventListener("wheel", (e) => {
    if (!on() || e.ctrlKey || zoomed() || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    if ((e.target.closest && e.target.closest(".expanded-menu")) || scrollsItself(e.target, e.deltaY)) return;
    e.preventDefault();
    if (menuOpen()) return; // the page stays put behind the open menu
    const now = performance.now();
    const newGesture = now - lastWheel > 220; // a trackpad's flick keeps sending events; one flick is one screen
    lastWheel = now;
    if (animating || !newGesture) return;
    go(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });

  window.addEventListener("keydown", (e) => {
    if (!on() || e.altKey || e.ctrlKey || e.metaKey || zoomed() || menuOpen()) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    // Space presses a focused button or link; the arrow and page keys still move the page after a click
    if (e.key === " " && t && t.closest && t.closest("button, a, [role='button']")) return;
    const down = e.key === "ArrowDown" || e.key === "PageDown" || (e.key === " " && !e.shiftKey);
    const up = e.key === "ArrowUp" || e.key === "PageUp" || (e.key === " " && e.shiftKey);
    if (!down && !up) return;
    e.preventDefault();
    if (!animating) go(down ? 1 : -1);
  });

  // In-page links (the dock tabs, "Read My Note") glide too.
  document.addEventListener("click", (e) => {
    if (!on() || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const link = e.target.closest && e.target.closest('a[href^="#"]');
    if (!link) return;
    const id = link.getAttribute("href").slice(1);
    const target = id && document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    glide(target.getBoundingClientRect().top + window.scrollY);
    if (history.replaceState) history.replaceState(null, "", `#${id}`);
  });

  // After a scrollbar drag or a touch swipe, settle on the nearest screen (what scroll-snap used to do).
  window.addEventListener("scrollend", () => {
    if (!on() || animating) return;
    const y = window.scrollY;
    const list = stops();
    const next = list.find((s) => s >= y);
    const prev = list.filter((s) => s <= y).pop();
    if (next === undefined || prev === undefined || next === prev) return;
    if (next - prev > window.innerHeight + 4) return; // inside a tall screen: stay where the reader is
    glide(y - prev < next - y ? prev : next);
  });

  const place = () => root.classList.toggle("ed-pager", on());
  place();
  [desktop, calm].forEach((mq) => {
    if (mq.addEventListener) mq.addEventListener("change", place);
    else if (mq.addListener) mq.addListener(place);
  });
  pageScrollTo = (y) => (on() ? glide(y) : window.scrollTo({ top: y, behavior: "smooth" }));
}

// A Note to You (Aniket, 19 Dec 2026): on desktop the letter card stays on screen and each scroll step turns one
// page of the letter, so the whole note is read without the card ever growing past the screen.
function initializeNoteStory() {
  const section = document.getElementById("the-note");
  if (!section) return;
  const pages = Array.from(section.querySelectorAll(".letter-page"));
  if (pages.length < 2) return;
  const progress = section.querySelector(".letter-progress");
  const count = section.querySelector(".letter-progress-count b");
  const next = section.querySelector(".letter-next");
  const root = document.documentElement;
  const desktop = window.matchMedia("(min-width: 1025px) and (min-height: 640px)");
  let current = -1;

  const top = () => section.getBoundingClientRect().top + window.scrollY;
  const step = () => (section.offsetHeight - window.innerHeight) / (pages.length - 1);

  const show = (index) => {
    if (index === current) return;
    current = index;
    pages.forEach((page, i) => {
      page.classList.toggle("is-current", i === index);
      page.classList.toggle("is-past", i < index);
    });
    if (count) count.textContent = String(index + 1);
    section.style.setProperty("--letter-progress", String(index + 1));
    const last = index === pages.length - 1;
    if (progress) progress.classList.toggle("is-last", last);
    if (next && next.firstChild) {
      next.firstChild.textContent = !root.classList.contains("note-story")
        ? "Read the full note "
        : last ? "Keep scrolling " : "Keep reading ";
    }
  };

  const update = () => {
    if (!root.classList.contains("note-story")) return show(0);
    const s = step();
    const index = s > 0 ? Math.round((window.scrollY - top()) / s) : 0;
    show(Math.max(0, Math.min(pages.length - 1, index)));
  };

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      update();
    });
  };

  const place = () => {
    root.classList.toggle("note-story", desktop.matches);
    current = -1;
    // In the pinned story the button scrolls; elsewhere it opens the rest of the note
    if (next) {
      if (desktop.matches) next.removeAttribute("aria-expanded");
      else next.setAttribute("aria-expanded", String(section.classList.contains("is-letter-open")));
    }
    update();
  };

  if (next) {
    next.addEventListener("click", () => {
      // Phones and tablets show the first page and this button; it opens the rest of the letter in place
      if (!root.classList.contains("note-story")) {
        section.classList.add("is-letter-open");
        next.setAttribute("aria-expanded", "true");
        // The button hides once the note is open, so focus moves to the page that just appeared
        if (pages[1]) {
          pages[1].setAttribute("tabindex", "-1");
          pages[1].focus({ preventScroll: true });
        }
        return;
      }
      const target = current < pages.length - 1 ? top() + step() * (current + 1) : top() + section.offsetHeight;
      if (pageScrollTo) pageScrollTo(Math.round(target));
      else window.scrollTo({ top: Math.round(target), behavior: "smooth" });
    });
  }

  place();
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  if (desktop.addEventListener) desktop.addEventListener("change", place);
  else if (desktop.addListener) desktop.addListener(place);
}

// Scroll animations (Aniket, 19 Dec 2026): each screen's content rises in as it comes into view, children one after
// another. When an item has finished, its reveal classes come off so its own hover transitions work again.
function initializeReveal() {
  if (!("IntersectionObserver" in window)) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const groups = [
    [".hero-left > *", "", 90],
    [".hero-portrait-stage", "reveal--zoom", 0],
    [".hero-quote-card", "reveal--right", 0],
    [".proof-cell", "", 90],
    [".founder-letter-card", "", 0],
    [".clarity-panel-head", "reveal--left", 0],
    [".dilemma-list", "reveal--right", 0],
    [".ed-section-head", "", 0],
    [".placed-companies-marquee", "", 0],
    [".carousel-wrapper", "", 0],
    [".spine-grid > *", "", 90],
    [".curriculum-top-bar .view-all-days-btn", "", 0],
    [".journey-rail", "reveal--left", 0],
    [".journey-stage", "reveal--right", 0],
    [".lms-window", "", 0],
    [".fit-col", "", 120],
    [".get-certified .ed-container > *:not(.ed-section-head)", "", 100],
    [".mentor-editorial-card", "reveal--zoom", 0],
    [".faq-item", "", 60],
    [".faq-reader", "reveal--right", 0],
    [".final-cta-section .ed-container > *", "", 100],
  ];

  const items = [];
  groups.forEach(([selector, variant, step]) => {
    document.querySelectorAll(selector).forEach((el, i) => {
      if (el.classList.contains("reveal")) return;
      el.classList.add("reveal");
      if (variant) el.classList.add(variant);
      if (step) el.style.setProperty("--reveal-delay", `${Math.min(i, 8) * step}ms`);
      items.push(el);
    });
  });
  if (!items.length) return;

  const settle = (el) => {
    const delay = parseInt(el.style.getPropertyValue("--reveal-delay"), 10) || 0;
    setTimeout(() => {
      el.classList.remove("reveal", "reveal--left", "reveal--right", "reveal--zoom");
      el.style.removeProperty("--reveal-delay");
    }, delay + 800);
  };

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-in");
      observer.unobserve(entry.target);
      settle(entry.target);
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });

  document.documentElement.classList.add("js-reveal");
  items.forEach((el) => observer.observe(el));
}

function safe(fn, label) {
  try {
    fn();
  } catch (err) {
    console.error(`[fresher-page] ${label} failed:`, err);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  safe(initializeReadingChrome, "readingChrome");
  safe(initializeDilemmas, "dilemmas");
  safe(initializeCarousel, "carousel");
  safe(initializeJourneyExplorer, "journeyExplorer");
  safe(initializeLmsWindow, "lmsWindow");
  safe(initializeFaq, "faq");
  safe(initializeHeaderCta, "headerCta");
  safe(initializeDockNav, "dockNav");
  safe(initializePager, "pager");
  safe(initializeNoteStory, "noteStory");
  safe(initializeReveal, "reveal");
});
