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

/* ─── STORY PAGE (20 Dec 2026): pickers, the LMS filter, reveals, the top bar and the light/dark switch ─── */
const WIDE_QUERY = "(min-width: 1025px)";

/* A picker is a list with one card. Wide screens: the list sits beside the chosen card, and one is always chosen.
   Phones and tablets: an open-and-close list, where a second tap closes the open card. */
const initializePickers = () => {
  const wide = window.matchMedia(WIDE_QUERY);
  document.querySelectorAll("[data-picker]").forEach((root) => {
    const items = [...root.children].filter((el) => el.classList.contains("pk-item"));
    if (!items.length) return;
    const shown = () => items.filter((item) => !item.hidden);
    const current = () => items.find((item) => item.classList.contains("is-active") && !item.hidden);

    const setActive = (target) => {
      items.forEach((item) => {
        const on = item === target;
        item.classList.toggle("is-active", on);
        item.querySelector(".pk-btn")?.setAttribute("aria-expanded", String(on));
      });
    };
    const refresh = () => {
      const active = current();
      if (wide.matches) {
        if (!active) setActive(shown()[0] || null);
      } else if (!active) {
        setActive(null);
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
        // The card that just closed above may have pulled this one off the top of the screen.
        requestAnimationFrame(() => {
          const top = button.getBoundingClientRect().top;
          if (top < 76) window.scrollBy({ top: top - 88, behavior: "auto" });
        });
      });
      item.querySelectorAll("[data-step]").forEach((stepButton) => {
        stepButton.addEventListener("click", () => {
          const list = shown();
          let next = list.indexOf(item) + Number(stepButton.dataset.step);
          if (stepButton.hasAttribute("data-wrap")) next = (next + list.length) % list.length;
          if (list[next]) setActive(list[next]);
        });
      });
    });

    root.addEventListener("pk:refresh", refresh);
    wide.addEventListener("change", refresh);
    refresh();
  });
};

/* Inside the LMS: the categories on the left filter the tools. */
const initializeLmsFilter = () => {
  const tools = document.querySelector(".pk--tools");
  const cats = [...document.querySelectorAll(".lms-cat")];
  if (!tools || !cats.length) return;
  cats.forEach((cat) => {
    cat.addEventListener("click", () => {
      const filter = cat.dataset.filter;
      cats.forEach((other) => {
        const on = other === cat;
        other.classList.toggle("is-active", on);
        other.setAttribute("aria-pressed", String(on));
      });
      tools.querySelectorAll(".pk-item").forEach((item) => {
        item.hidden = filter !== "all" && item.dataset.category !== filter;
      });
      tools.dispatchEvent(new CustomEvent("pk:refresh"));
    });
  });
};

/* Sections rise in, and the hand-drawn marks draw themselves, as they come into view. */
const initializeReveal = () => {
  const items = [...document.querySelectorAll("[data-reveal]")];
  if (!items.length) return;
  if (!("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("is-in"));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-in");
      observer.unobserve(entry.target);
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  items.forEach((el) => observer.observe(el));
};

/* Top bar: a hairline once the page has scrolled, and the link of the section on screen is lit. */
const initializeTopBar = () => {
  const header = document.getElementById("siteHeader");
  if (header) {
    const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }
  const links = [...document.querySelectorAll(".header-nav-link[href^='#']")];
  if (!links.length || !("IntersectionObserver" in window)) return;
  const byId = new Map(links.map((link) => [link.getAttribute("href").slice(1), link]));
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const link = byId.get(entry.target.id);
      links.forEach((other) => {
        const on = other === link;
        other.classList.toggle("is-current", on);
        if (on) other.setAttribute("aria-current", "true"); else other.removeAttribute("aria-current");
      });
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  document.querySelectorAll("main section[id]").forEach((section) => observer.observe(section));
};

/* www only: this page is dark unless the reader picks light. The choice is kept for this page alone. */
const initializeThemeSwitch = () => {
  const button = document.getElementById("storyThemeToggle");
  if (!button) return;
  const root = document.documentElement;
  const paint = () => {
    const light = root.getAttribute("data-theme") === "light";
    button.innerHTML = `<i class="fas ${light ? "fa-moon" : "fa-sun"}" aria-hidden="true"></i>`;
    button.setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode");
  };
  button.addEventListener("click", () => {
    const light = root.getAttribute("data-theme") !== "light";
    if (light) root.setAttribute("data-theme", "light"); else root.removeAttribute("data-theme");
    try { localStorage.setItem("msc-fresher-theme", light ? "light" : "dark"); } catch (e) {}
    paint();
  });
  paint();
};

function safe(fn, label) {
  try {
    fn();
  } catch (err) {
    console.error(`[fresher-page] ${label} failed:`, err);
  }
}

// The two lines in "the system" section: they come down from Padam, split, and end exactly on top of
// each list's pill. Drawn in pixels from the real column positions, so they meet the pill at any width.
const initializeSystemFlow = () => {
  const panel = document.querySelector(".st-system-panel");
  const svg = panel && panel.querySelector(".st-system-flow");
  const cols = panel ? panel.querySelectorAll(".st-system-col") : [];
  if (!svg || cols.length < 2) return;
  const paths = svg.querySelectorAll("path");
  const draw = () => {
    const h = svg.getBoundingClientRect().height;
    const w = panel.clientWidth;
    if (!h || !w || getComputedStyle(svg).display === "none") return;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const mid = w / 2;
    const r = 22;
    const run = h - Math.min(48, h * 0.3); // the height where the lines turn sideways
    cols.forEach((col, i) => {
      const pill = col.querySelector(".st-system-pill");
      if (!paths[i] || !pill) return;
      // offsetLeft/offsetTop ignore the reveal animation's transform, so the end point is where the pill settles.
      const x = col.offsetLeft + col.offsetWidth / 2;
      const end = h + col.offsetTop + pill.offsetTop;
      const sx = mid + (i ? 2 : -2);
      const dir = x < sx ? -1 : 1;
      paths[i].setAttribute("d", `M${sx} 0 V${run - r} Q${sx} ${run} ${sx + dir * r} ${run} H${x - dir * r} Q${x} ${run} ${x} ${run + r} V${end}`);
    });
  };
  draw();
  window.addEventListener("resize", draw, { passive: true });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
};

/* Desktop, one section per screen: when a section's content is much shorter than the screen, scale it up
   (CSS zoom) so it takes about half of the empty space above and below it. The width shrinks by the same
   factor before zooming, so the section still spans the page and never gets wider than it. The height used
   is the tallest the content can get, with every item of every picker in it tried, so picking a long item
   can't push the content off the screen. The first two sections are drawn for the screen already. */
const FIT_QUERY = "(min-width: 1025px) and (min-height: 600px)";
const FIT_SHARE = 0.5;
const FIT_MAX = 1.4;
const initializeFitScale = () => {
  const fitQuery = window.matchMedia(FIT_QUERY);
  const sections = [...document.querySelectorAll("main section.st-sec")].filter((section) => !section.matches("#hero, #the-system, .st-final"));
  if (!sections.length) return;

  // Height of the section's content (all its blocks, with their margins) at the tallest it can get: every
  // item of every picker in it is tried.
  const contentHeight = (parts) => parts.reduce((sum, part) => {
    const style = getComputedStyle(part);
    return sum + part.offsetHeight + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
  }, 0);
  const tallest = (parts) => {
    let height = contentHeight(parts);
    parts.forEach((part) => part.querySelectorAll("[data-picker]").forEach((root) => {
      const items = [...root.children].filter((el) => el.classList.contains("pk-item") && !el.hidden);
      const chosen = items.filter((el) => el.classList.contains("is-active"));
      items.forEach((item) => {
        items.forEach((el) => el.classList.toggle("is-active", el === item));
        height = Math.max(height, contentHeight(parts));
      });
      items.forEach((el) => el.classList.toggle("is-active", chosen.includes(el)));
    }));
    return height;
  };

  const fit = (section) => {
    const parts = [...section.children].filter((el) => el instanceof HTMLElement);
    if (!parts.length) return;
    parts.forEach((part) => {
      part.style.zoom = "";
      part.style.width = "";
      part.style.maxHeight = "";
    });
    if (!fitQuery.matches) return;
    const style = getComputedStyle(section);
    const room = section.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 8;
    const widths = parts.map((part) => part.offsetWidth);
    parts.forEach((part) => { part.style.maxHeight = "none"; });
    const setWidths = (zoom) => parts.forEach((part, n) => { part.style.width = `${widths[n] / zoom}px`; });
    const reset = () => parts.forEach((part) => {
      part.style.width = "";
      part.style.maxHeight = "";
    });
    const height = tallest(parts);
    if (!room || !height || height >= room) {
      reset();
      return;
    }
    const target = height + (room - height) * FIT_SHARE;
    // A narrower layout wraps more text and grows taller, in steps, so search for the largest zoom whose
    // scaled height still lands within the target.
    const fits = (zoom) => {
      setWidths(zoom);
      return tallest(parts) * zoom <= target;
    };
    let low = 1;
    let high = Math.min(FIT_MAX, target / height);
    if (fits(high)) {
      low = high;
    } else {
      for (let step = 0; step < 6; step++) {
        const mid = (low + high) / 2;
        if (fits(mid)) low = mid;
        else high = mid;
      }
    }
    if (low <= 1.01) {
      reset();
      return;
    }
    setWidths(low);
    parts.forEach((part) => { part.style.zoom = String(Math.round(low * 1000) / 1000); });
  };

  const fitAll = () => sections.forEach(fit);
  let queued = 0;
  const queue = () => {
    cancelAnimationFrame(queued);
    queued = requestAnimationFrame(fitAll);
  };
  fitAll();
  window.addEventListener("resize", queue, { passive: true });
  window.addEventListener("load", queue);
  // Pictures load lazily as the page scrolls, and a section's height is only right once its pictures have arrived.
  sections.forEach((section) => section.querySelectorAll("img").forEach((img) => {
    if (!img.complete) img.addEventListener("load", queue, { once: true });
  }));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(queue);
};

/* Energy along the threads: a glow runs from each worry into Padam on the first screen, then from Padam down the
   two lines into the lists on the second. While the page scrolls between the two screens the glow follows the
   scroll; when it rests, the glow keeps looping on whichever lines are on screen. Desktop only, where the lines are
   drawn, and off for anyone who has asked for less motion. */
const initializeEnergy = () => {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const hero = document.getElementById("hero");
  const system = document.getElementById("the-system");
  const heroSvg = hero && hero.querySelector(".st-flow");
  const systemSvg = system && system.querySelector(".st-system-flow");
  if (!heroSvg || !systemSvg) return;

  const clamp = (v) => Math.min(1, Math.max(0, v));
  const COLORS = ["#ff8a3d", "#ff4fa3", "#5aa8ff"];
  const TRAIL = [1, 0.8, 0.64, 0.5, 0.38, 0.28, 0.19, 0.12, 0.06];
  const makeLayer = (svg, className) => {
    const layer = document.createElement("div");
    layer.className = `st-energy ${className}`;
    layer.setAttribute("aria-hidden", "true");
    svg.after(layer);
    return layer;
  };
  const makeSpark = (layer, path, color, strength) => {
    const dots = TRAIL.map((fade, k) => {
      const dot = document.createElement("span");
      dot.className = k === 0 ? "st-spark" : "st-spark st-spark--trail";
      dot.style.setProperty("--c", color);
      dot.style.setProperty("--s", String(1 - k * 0.08));
      layer.appendChild(dot);
      return { dot, fade };
    });
    return { path, dots, strength, samples: null, key: "" };
  };

  const heroLayer = makeLayer(heroSvg, "st-energy--hero");
  const systemLayer = makeLayer(systemSvg, "st-energy--system");
  const heroSparks = [...heroSvg.querySelectorAll("path")].map((path) => {
    const startX = path.getPointAtLength(0).x;
    const color = startX < 38 ? COLORS[0] : startX < 62 ? COLORS[1] : COLORS[2];
    return makeSpark(heroLayer, path, color, Number(path.getAttribute("opacity") || 1) > 0.3 ? 1 : 0.55);
  });
  const systemSparks = [...systemSvg.querySelectorAll("path")].map((path, i) => makeSpark(systemLayer, path, i ? COLORS[2] : COLORS[0], 1));

  // A path is sampled once into points along its length; the system lines are redrawn on resize, so their
  // samples are rebuilt whenever the path changes.
  const pointAt = (spark, t) => {
    const d = spark.path.getAttribute("d");
    if (spark.key !== d) {
      const length = spark.path.getTotalLength();
      spark.samples = Array.from({ length: 161 }, (_, n) => spark.path.getPointAtLength((length * n) / 160));
      spark.key = d;
    }
    const at = Math.min(160, Math.max(0, t * 160));
    const n = Math.floor(at);
    const a = spark.samples[n];
    const b = spark.samples[Math.min(160, n + 1)];
    const f = at - n;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };
  // The system lines start well above their section and are cut off at its top edge; this is how far along each
  // line that edge sits, so the glow can run over the part people can see.
  const visibleFrom = (spark) => {
    const length = spark.path.getTotalLength() || 1;
    const above = system.getBoundingClientRect().top - systemSvg.getBoundingClientRect().top;
    return clamp(above / length);
  };
  const place = (sparks, layer, svg, timeOf) => {
    const box = svg.viewBox.baseVal;
    const sx = layer.clientWidth / (box && box.width ? box.width : 100);
    const sy = layer.clientHeight / (box && box.height ? box.height : 100);
    sparks.forEach((spark, i) => {
      const shown = getComputedStyle(spark.path).display !== "none";
      const t = shown ? timeOf(i, spark) : -1;
      spark.dots.forEach(({ dot, fade }, k) => {
        const tk = t - k * 0.009;
        if (t < 0 || tk <= 0 || tk >= 1) {
          dot.style.opacity = "0";
          return;
        }
        const p = pointAt(spark, tk);
        const ends = Math.min(1, tk / 0.06, (1 - tk) / 0.1);
        dot.style.opacity = String(fade * ends * spark.strength);
        dot.style.transform = `translate(${p.x * sx}px, ${p.y * sy}px)`;
      });
    });
  };
  const hide = (sparks) => sparks.forEach((spark) => spark.dots.forEach(({ dot }) => { dot.style.opacity = "0"; }));

  const inView = new Set();
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => (entry.isIntersecting ? inView.add(entry.target) : inView.delete(entry.target)));
    wake();
  });
  observer.observe(hero);
  observer.observe(system);

  let lastScroll = -Infinity;
  let restStart = performance.now();
  let frame = 0;
  const HERO_LOOP = 2600;
  const SYSTEM_LOOP = 1900;
  const tick = (now) => {
    frame = 0;
    const drawn = getComputedStyle(heroSvg).display !== "none" && getComputedStyle(systemSvg).display !== "none";
    if (!drawn || document.hidden || !inView.size) {
      hide(heroSparks);
      hide(systemSparks);
      return;
    }
    if (now - lastScroll < 650) {
      // Scrolling: the glow follows the page from the worries into Padam, then down to the lists.
      const top = hero.getBoundingClientRect().top;
      const height = hero.offsetHeight || 1;
      const travelled = -top / height;
      const heroT = clamp(travelled / 0.55);
      const systemT = clamp((travelled - 0.45) / 0.55);
      place(heroSparks, heroLayer, heroSvg, (i) => (heroT > 0 && heroT < 1 ? clamp(heroT * 1.12 - (i % 5) * 0.025) : -1));
      place(systemSparks, systemLayer, systemSvg, (i, spark) => {
        if (systemT <= 0 || systemT >= 1) return -1;
        const from = visibleFrom(spark);
        return from + (1 - from) * systemT;
      });
      restStart = now;
    } else {
      // Resting: loop on the lines that are on screen, each worry a little after the last.
      const rest = now - restStart;
      if (inView.has(hero)) {
        place(heroSparks, heroLayer, heroSvg, (i) => {
          const cycle = rest / HERO_LOOP - (i * 0.23) % 1;
          return cycle < 0 ? -1 : cycle % 1;
        });
      } else hide(heroSparks);
      if (inView.has(system)) {
        place(systemSparks, systemLayer, systemSvg, (i, spark) => {
          const cycle = rest / SYSTEM_LOOP - 0.15;
          if (cycle < 0) return -1;
          const from = visibleFrom(spark);
          return from + (1 - from) * (cycle % 1);
        });
      } else hide(systemSparks);
    }
    frame = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };
  window.addEventListener("scroll", () => { lastScroll = performance.now(); wake(); }, { passive: true });
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("resize", wake, { passive: true });
  wake();
};

document.addEventListener("DOMContentLoaded", () => {
  safe(initializeCarousel, "carousel");
  safe(initializePickers, "pickers");
  safe(initializeLmsFilter, "lmsFilter");
  safe(initializeTopBar, "topBar");
  safe(initializeThemeSwitch, "themeSwitch");
  safe(initializeReveal, "reveal");
  safe(initializeSystemFlow, "systemFlow");
  safe(initializeEnergy, "energy");
  safe(initializeFitScale, "fitScale");
});
