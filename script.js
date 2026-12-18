(() => {
  const defaultProfile = {
    name: "Alya Putri",
    gender: "Perempuan",
    age: 25,
    weight: 60,
    activity: "Sedang",
    wake: "06:00",
    sleep: "22:00"
  };
  const articles = {
    dehydration: {
      title: "Bahaya Dehidrasi yang Perlu Kamu Kenali",
      body: "<p>Dehidrasi terjadi ketika cairan yang keluar dari tubuh lebih banyak daripada yang masuk. Kondisi ini dapat memengaruhi energi dan fungsi tubuh.</p><h3>Perhatikan sinyal tubuh</h3><ul><li>Rasa haus dan mulut terasa kering.</li><li>Urine lebih pekat atau frekuensi buang air kecil berkurang.</li><li>Tubuh terasa lelah, pusing, atau sulit berkonsentrasi.</li></ul><p>Minum secara berkala dapat membantu menjaga asupan cairan. Jika keluhan terasa berat atau tidak membaik, hubungi tenaga kesehatan.</p>"
    },
    water: {
      title: "Pentingnya Minum Air Putih Setiap Hari",
      body: "<p>Air membantu menjaga keseimbangan cairan, mengatur suhu tubuh, dan mendukung berbagai fungsi tubuh sehari-hari.</p><h3>Bangun kebiasaan yang realistis</h3><ul><li>Mulai hari dengan segelas air.</li><li>Sediakan botol minum agar lebih mudah mengingat.</li><li>Minum bertahap sepanjang hari sesuai kebutuhan.</li></ul><p>Kebutuhan setiap orang berbeda. Perhatikan kondisi tubuh, aktivitas, cuaca, dan saran tenaga kesehatan.</p>"
    },
    urolithiasis: {
      title: "Mengenal Urolithiasis (Batu Saluran Kemih)",
      body: "<p>Urolithiasis adalah istilah medis untuk batu yang terbentuk di saluran kemih. Ukuran dan lokasi batu dapat berbeda-beda, dan hanya tenaga kesehatan yang dapat memastikan diagnosis.</p><h3>Kapan perlu mencari bantuan?</h3><p>Nyeri hebat, darah dalam urine, demam, atau kesulitan buang air kecil perlu dinilai oleh tenaga kesehatan. Jangan menunda pertolongan jika gejala mengkhawatirkan.</p><p>Asupan cairan yang sesuai dapat menjadi salah satu bagian dari kebiasaan sehat, tetapi bukan pengganti pemeriksaan atau perawatan medis.</p>"
    },
    kidney: {
      title: "Tips Sederhana Menjaga Kesehatan Ginjal",
      body: "<p>Ginjal membantu menyaring darah dan menjaga keseimbangan cairan tubuh. Kebiasaan sehari-hari dapat mendukung kesehatan secara umum.</p><h3>Kebiasaan yang bisa dipertimbangkan</h3><ul><li>Penuhi kebutuhan cairan sesuai kondisi dan saran tenaga kesehatan.</li><li>Pilih pola makan seimbang dan batasi garam berlebih.</li><li>Jaga tekanan darah dan gula darah tetap terpantau.</li><li>Gunakan obat sesuai petunjuk dan konsultasikan pemakaian jangka panjang.</li></ul><p>Bila memiliki kondisi medis tertentu, konsultasikan kebutuhan cairan dan pola hidup dengan dokter.</p>"
    }
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const mlFormat = value => Math.round(value).toLocaleString("id-ID");
  async function apiRequest(action, options = {}) {
    const response = await fetch(`api.php?action=${encodeURIComponent(action)}`, {
      method: options.method || (action === "me" ? "GET" : "POST"),
      headers: options.body ? { "Content-Type": "application/json" } : {},
      body: options.body,
      credentials: "same-origin",
      cache: "no-store"
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("Server tidak mengirim respons yang valid. Pastikan aplikasi dibuka melalui Laragon.");
    }
    if (!response.ok) {
      throw new Error(result.error || "Permintaan tidak dapat diproses. Coba lagi.");
    }
    return result;
  }

  let currentUserEmail = null;
  let profile = { ...defaultProfile };
  let consumed = 0;
  let waterLogs = [];
  let reminderSettings = {
    enabled: true,
    start: "07:00",
    end: "21:00",
    interval: 2
  };
  let toastTimer;
  let modalReturnFocus = null;
  const modal = $("#profileModal");
  const authScreen = $("#authScreen");
  const appShell = $(".app-shell");

  const estimate = data => {
    const activityBonus = {
      Rendah: 0,
      Sedang: 1,
      Tinggi: 2
    } [data.activity] || 1;
    const ageAdjustment = Number(data.age) >= 60 ? -1 : 0;
    const rate = Math.min(35, Math.max(30, 32 + activityBonus + ageAdjustment));
    return {
      rate,
      amount: Math.round(Number(data.weight) * rate / 50) * 50
    };
  };
  const goal = () => estimate(profile).amount;

  function setAuthFeedback(message, success = false) {
    const feedback = $("#authFeedback");
    feedback.textContent = message;
    feedback.classList.toggle("success", success);
  }

  function setAuthMode(mode) {
    const isRegister = mode === "register";
    $("#loginForm").hidden = isRegister;
    $("#registerForm").hidden = !isRegister;
    $("#authHeading").textContent = isRegister ? "Buat akun HydroCare" : "Selamat datang kembali";
    $("#authSubtitle").textContent = isRegister
      ? "Daftar gratis untuk mulai membangun kebiasaan hidrasi sehat."
      : "Masuk untuk melanjutkan perjalanan hidrasi sehatmu.";
    $$("[data-auth-mode]").forEach(tab => {
      const selected = tab.dataset.authMode === mode;
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", String(selected));
    });
    setAuthFeedback("");
  }

  function setAuthVisibility() {
    const signedIn = Boolean(currentUserEmail);
    authScreen.hidden = signedIn;
    appShell.setAttribute("aria-hidden", String(!signedIn));
    document.body.classList.toggle("auth-locked", !signedIn);
  }

  function activateAccount(account, navigate = true) {
    currentUserEmail = account.email;
    profile = { ...defaultProfile, ...account.profile };
    consumed = account.consumed;
    waterLogs = account.logs;
    reminderSettings = {
      enabled: true,
      start: "07:00",
      end: "21:00",
      interval: 2,
      ...account.reminder
    };
    $("#reminderToggle").checked = reminderSettings.enabled;
    $("#startTime").value = reminderSettings.start;
    $("#endTime").value = reminderSettings.end;
    $("#interval").value = String(reminderSettings.interval);
    $("#reminderStatus").textContent = reminderSettings.enabled ? "Kamu akan diingatkan" : "Pengingat sedang nonaktif";
    syncProfile();
    renderSchedule();
    if (navigate) setSection("dashboard");
    setAuthVisibility();
  }

  function deactivateAccount() {
    const previousEmail = currentUserEmail;
    currentUserEmail = null;
    profile = { ...defaultProfile };
    consumed = 0;
    waterLogs = [];
    reminderSettings = {
      enabled: true,
      start: "07:00",
      end: "21:00",
      interval: 2
    };
    $("#loginEmail").value = previousEmail || "";
    $("#loginPassword").value = "";
    $("#reminderToggle").checked = reminderSettings.enabled;
    $("#startTime").value = reminderSettings.start;
    $("#endTime").value = reminderSettings.end;
    $("#interval").value = String(reminderSettings.interval);
    $("#reminderStatus").textContent = reminderSettings.enabled ? "Kamu akan diingatkan" : "Pengingat sedang nonaktif";
    syncProfile();
    renderSchedule();
    setAuthMode("login");
    setAuthVisibility();
  }

  function showToast(message) {
    const toast = $("#toast");
    $("span", toast).textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
  }

  function updateHydration() {
    const target = goal();
    const percent = Math.min(100, Math.round(consumed / target * 100));
    $("#consumedAmount").textContent = mlFormat(consumed);
    $("#targetAmount").textContent = `${mlFormat(target)} ml`;
    $("#targetLiters").textContent = (target / 1000).toFixed(1).replace(".", ",");
    $("#progressPercent").textContent = `${percent}%`;
    $("#progressBar").style.width = `${percent}%`;
    $("#waterFill").style.height = `${Math.max(7, percent)}%`;
    $("#remainingAmount").textContent = `${mlFormat(Math.max(0, target - consumed))} ml`;
    $("#historyTarget").textContent = `${mlFormat(target)} ml`;
    $("#historyConsumed").textContent = `${mlFormat(consumed)} ml`;
    const todayBar = $(".today-bar");
    if (todayBar) {
      todayBar.style.setProperty("--h", `${Math.min(100, consumed / target * 100)}%`);
      todayBar.dataset.value = `${mlFormat(consumed)} ml`;
    }
    renderLogs();
  }

  function renderLogs() {
    const list = $("#logList");
    list.innerHTML = "";
    [...waterLogs].reverse().forEach(log => {
      const row = document.createElement("div");
      row.className = "log-entry";
      row.innerHTML = `<span class="log-drop"><i class="fa-solid fa-droplet"></i></span><span><strong>Air putih</strong><small>${log.time} · ${log.amount >= 400 ? "1 botol" : "1 gelas"}</small></span><b>+${mlFormat(log.amount)} ml</b>`;
      list.append(row);
    });
  }

  function syncProfile() {
    const name = profile.name.trim() || defaultProfile.name;
    const firstName = name.split(/\s+/)[0];
    const target = goal();
    const hour = new Date().getHours();
    const greeting = hour < 4 ? "Selamat malam" : hour < 11 ? "Selamat pagi" : hour < 15 ? "Selamat siang" : hour < 18 ? "Selamat sore" : "Selamat malam";
    $("#greeting").innerHTML = `${greeting}, ${escapeHtml(firstName)} <span class="wave">✦</span>`;
    $("#sidebarName").textContent = name;
    $("#sidebarEmail").textContent = currentUserEmail || "Member HydroCare";
    $(".top-profile .avatar").textContent = firstName[0].toUpperCase();
    $(".sidebar-user .avatar").textContent = firstName[0].toUpperCase();
    $("#profileAvatar").textContent = firstName[0].toUpperCase();
    $("#profileName").textContent = name;
    $("#detailName").textContent = name;
    $("#detailGender").textContent = profile.gender;
    $("#detailAge").textContent = profile.age;
    $("#detailWeight").textContent = profile.weight;
    $("#detailActivity").textContent = profile.activity;
    $("#detailWake").textContent = profile.wake.replace(":", ".");
    $("#detailSleep").textContent = profile.sleep.replace(":", ".");
    $("#profileTarget").innerHTML = `${mlFormat(target)} ml <em>(${(target / 1000).toFixed(1).replace(".", ",")} liter)</em>`;
    const result = estimate(profile);
    $("#calcMl").innerHTML = `${mlFormat(result.amount)} <em>ml</em>`;
    $("#calcLiter").innerHTML = `${(result.amount / 1000).toFixed(1).replace(".", ",")} <em>liter</em>`;
    $("#calcFormula").innerHTML = `${result.rate} <em>ml/kg</em>`;
    $("#nameInput").value = profile.name;
    $("#genderInput").value = profile.gender;
    $("#ageInput").value = profile.age;
    $("#weightInput").value = profile.weight;
    $("#activityInput").value = profile.activity;
    $("#wakeInput").value = profile.wake;
    $("#sleepInput").value = profile.sleep;
    updateEstimatePreview();
    updateHydration();
  }

  function escapeHtml(text) {
    const element = document.createElement("span");
    element.textContent = text;
    return element.innerHTML;
  }

  function updateEstimatePreview() {
    const draft = {
      weight: $("#weightInput").value || 60,
      age: $("#ageInput").value || 25,
      activity: $("#activityInput").value || "Sedang"
    };
    $("#modalEstimate").textContent = `${mlFormat(estimate(draft).amount)} ml / hari`;
  }

  function openModal() {
    modalReturnFocus = document.activeElement;
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    $("#nameInput").focus();
  }

  function closeModal() {
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    if (modalReturnFocus && typeof modalReturnFocus.focus === "function") modalReturnFocus.focus();
  }

  function renderSchedule() {
    const start = $("#startTime").value || "07:00";
    const end = $("#endTime").value || "21:00";
    const intervalHours = Number($("#interval").value);
    const startMinutes = start.split(":").reduce((hours, part) => hours * 60 + Number(part), 0);
    const endMinutes = end.split(":").reduce((hours, part) => hours * 60 + Number(part), 0);
    const timeline = $("#timeline");
    timeline.innerHTML = "";
    const slots = [];
    if (endMinutes > startMinutes && intervalHours > 0) {
      for (let time = startMinutes; time <= endMinutes && slots.length < 16; time += intervalHours * 60) slots.push(time);
    }
    if (!slots.length) {
      const error = document.createElement("p");
      error.className = "form-error";
      error.textContent = "Jam selesai harus lebih lambat dari jam mulai.";
      timeline.append(error);
      return false;
    }
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const nextSlotIndex = reminderSettings.enabled ? slots.findIndex(minutes => minutes >= currentMinutes) : -1;
    slots.forEach((minutes, index) => {
      const hour = String(Math.floor(minutes / 60) % 24).padStart(2, "0");
      const minute = String(minutes % 60).padStart(2, "0");
      const className = reminderSettings.enabled && minutes < currentMinutes ? "completed" : index === nextSlotIndex ? "current" : "";
      const item = document.createElement("div");
      item.className = `timeline-item ${className}`;
      const period = minutes < 720 ? "Pagi" : minutes < 1020 ? "Siang" : "Malam";
      const title = index === 0 ? "Mulai hari dengan segelas air" : index === slots.length - 1 ? "Tegukan terakhir sebelum istirahat" : "Waktunya minum air";
      const marker = className === "completed" ? '<span class="timeline-done">Selesai</span>' : className === "current" ? '<span class="timeline-now">Berikutnya</span>' : "";
      const icon = className === "completed" ? '<i class="fa-solid fa-check"></i>' : className === "current" ? '<i class="fa-solid fa-droplet"></i>' : "";
      item.innerHTML = `<span class="timeline-line"></span><span class="timeline-dot">${icon}</span><span class="timeline-time">${hour}.${minute}</span><span class="timeline-text"><strong>${title}</strong><small>250 ml · ${period}</small></span>${marker}`;
      timeline.append(item);
    });
    return true;
  }

  function setSection(section, updateHash = true) {
    const target = document.getElementById(section);
    if (!target || !target.classList.contains("page-section")) return;
    $$(".page-section").forEach(page => page.classList.toggle("active", page === target));
    $$("[data-section]").forEach(link => link.classList.toggle("active", link.dataset.section === section));
    $("#pageCrumb").textContent = section === "settings" ? "Pengaturan" : ({
      dashboard: "Dashboard",
      reminder: "Water Reminder",
      history: "Water History",
      education: "Health Education",
      profile: "My Profile"
    } [section] || section);
    $("#sidebar").classList.remove("open");
    if (updateHash && location.hash !== `#${section}`) history.replaceState(null, "", `#${section}`);
    window.scrollTo({
      top: 0,
      behavior: "smooth"
    });
  }

  const date = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date());
  $("#todayDate").textContent = date.charAt(0).toUpperCase() + date.slice(1);
  $("#logDate").textContent = `Hari ini, ${date}`;
  $("#todayDate").setAttribute("datetime", new Date().toISOString().slice(0, 10));
  reminderSettings = {
    enabled: true,
    start: "07:00",
    end: "21:00",
    interval: 2,
    ...reminderSettings
  };
  $("#reminderToggle").checked = reminderSettings.enabled;
  $("#startTime").value = reminderSettings.start;
  $("#endTime").value = reminderSettings.end;
  $("#interval").value = String(reminderSettings.interval);
  $("#reminderStatus").textContent = reminderSettings.enabled ? "Kamu akan diingatkan" : "Pengingat sedang nonaktif";
  syncProfile();
  setSection(location.hash.slice(1) || "dashboard", false);
  renderSchedule();
  setAuthMode("login");
  setAuthVisibility();
  apiRequest("me").then(result => {
    if (result.authenticated) activateAccount(result.account);
  }).catch(error => {
    console.error("Sesi HydroCare gagal dimuat.", error);
    setAuthFeedback(error.message || "Tidak dapat membaca data akun di browser.");
  });

  $$("[data-auth-mode]").forEach(tab => tab.addEventListener("click", () => setAuthMode(tab.dataset.authMode)));
  $("#loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const email = $("#loginEmail").value.trim().toLowerCase();
    const password = $("#loginPassword").value;
    const submit = $("#loginForm button[type='submit']");
    submit.disabled = true;
    try {
      const result = await apiRequest("login", {
        method: "POST",
        body: JSON.stringify({ email, password })
      });
      activateAccount(result.account);
    } catch (error) {
      console.error("Login HydroCare gagal diproses.", error);
      setAuthFeedback(error.message || "Login tidak dapat diproses. Coba lagi.");
    } finally {
      submit.disabled = false;
    }
  });
  $("#registerForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;

    const name = $("#registerName").value.trim();
    const email = $("#registerEmail").value.trim().toLowerCase();
    const password = $("#registerPassword").value;
    const confirmPassword = $("#confirmPassword").value;
    if (!name) {
      setAuthFeedback("Nama lengkap wajib diisi.");
      return;
    }
    if (password !== confirmPassword) {
      setAuthFeedback("Konfirmasi kata sandi belum sama.");
      return;
    }
    const submit = $("#registerForm button[type='submit']");
    submit.disabled = true;
    try {
      const result = await apiRequest("register", {
        method: "POST",
        body: JSON.stringify({ name, email, password })
      });
      activateAccount(result.account);
    } catch (error) {
      console.error("Pendaftaran HydroCare gagal diproses.", error);
      setAuthFeedback(error.message || "Akun tidak dapat dibuat. Coba lagi.");
    } finally {
      submit.disabled = false;
    }
  });
  $("#logoutButton").addEventListener("click", async () => {
    try {
      await apiRequest("logout", { method: "POST" });
      deactivateAccount();
    } catch (error) {
      console.error("Logout HydroCare gagal diproses.", error);
      showToast(error.message || "Tidak dapat mengakhiri sesi. Coba lagi.");
    }
  });

  $$("[data-section]").forEach(link => link.addEventListener("click", event => {
    const section = link.dataset.section;
    if (!section) return;
    event.preventDefault();
    setSection(section);
  }));
  $("#menuToggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  document.addEventListener("click", event => {
    if (window.innerWidth <= 900 && $("#sidebar").classList.contains("open") &&
      !$("#sidebar").contains(event.target) && !$("#menuToggle").contains(event.target)) $("#sidebar").classList.remove("open");
  });
  $$(".onboarding-trigger").forEach(button => button.addEventListener("click", openModal));
  $("#editProfile").addEventListener("click", openModal);
  $("#closeModal").addEventListener("click", closeModal);
  modal.addEventListener("click", event => {
    if (event.target === modal) closeModal();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && modal.classList.contains("open")) closeModal();
  });
  ["weightInput", "ageInput", "activityInput"].forEach(id => $(`#${id}`).addEventListener("input", updateEstimatePreview));
  $("#profileForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const data = {
      name: $("#nameInput").value.trim(),
      gender: $("#genderInput").value,
      age: Number($("#ageInput").value),
      weight: Number($("#weightInput").value),
      activity: $("#activityInput").value,
      wake: $("#wakeInput").value,
      sleep: $("#sleepInput").value
    };
    if (!data.name || data.age < 13 || data.age > 110 || data.weight < 25 || data.weight > 250) {
      $("#formError").textContent = "Periksa kembali nama, usia (13–110 tahun), dan berat badan (25–250 kg).";
      return;
    }
    $("#formError").textContent = "";
    try {
      const result = await apiRequest("profile", {
        method: "PUT",
        body: JSON.stringify(data)
      });
      activateAccount(result.account, false);
      closeModal();
      showToast("Profil dan target hidrasi berhasil diperbarui.");
    } catch (error) {
      console.error("Profil HydroCare gagal disimpan.", error);
      $("#formError").textContent = error.message || "Profil tidak dapat disimpan. Coba lagi.";
    }
  });
  $("#addWater").addEventListener("click", async () => {
    const amount = 250;
    const button = $("#addWater");
    button.disabled = true;
    try {
      const result = await apiRequest("water", {
        method: "POST",
        body: JSON.stringify({ amount })
      });
      activateAccount(result.account, false);
      showToast(consumed >= goal() ? "Target harian tercapai! Kerja bagus." : "250 ml tercatat. Terima kasih sudah menjaga hidrasi!");
    } catch (error) {
      console.error("Catatan minum HydroCare gagal disimpan.", error);
      showToast(error.message || "Catatan minum tidak dapat disimpan. Coba lagi.");
    } finally {
      button.disabled = false;
    }
  });
  $("#reminderToggle").addEventListener("change", async event => {
    const previousSettings = { ...reminderSettings };
    reminderSettings.enabled = event.currentTarget.checked;
    $("#reminderStatus").textContent = reminderSettings.enabled ? "Kamu akan diingatkan" : "Pengingat sedang nonaktif";
    renderSchedule();
    try {
      const result = await apiRequest("reminder", {
        method: "PUT",
        body: JSON.stringify(reminderSettings)
      });
      activateAccount(result.account, false);
      showToast(reminderSettings.enabled ? "Pengingat minum diaktifkan." : "Pengingat minum dinonaktifkan.");
    } catch (error) {
      console.error("Pengaturan pengingat HydroCare gagal disimpan.", error);
      reminderSettings = previousSettings;
      $("#reminderToggle").checked = reminderSettings.enabled;
      $("#reminderStatus").textContent = reminderSettings.enabled ? "Kamu akan diingatkan" : "Pengingat sedang nonaktif";
      renderSchedule();
      showToast(error.message || "Pengaturan pengingat tidak dapat disimpan.");
    }
  });
  $("#saveReminder").addEventListener("click", async () => {
    const previousSettings = { ...reminderSettings };
    reminderSettings = {
      ...reminderSettings,
      start: $("#startTime").value,
      end: $("#endTime").value,
      interval: Number($("#interval").value),
      enabled: $("#reminderToggle").checked
    };
    if ($("#endTime").value <= $("#startTime").value) {
      showToast("Jam selesai harus lebih lambat dari jam mulai.");
      return;
    }
    if (!renderSchedule()) return;
    $("#reminderStatus").textContent = reminderSettings.enabled ? "Kamu akan diingatkan" : "Pengingat sedang nonaktif";
    try {
      const result = await apiRequest("reminder", {
        method: "PUT",
        body: JSON.stringify(reminderSettings)
      });
      activateAccount(result.account, false);
      showToast("Jadwal pengingat berhasil disimpan.");
    } catch (error) {
      console.error("Jadwal HydroCare gagal disimpan.", error);
      reminderSettings = previousSettings;
      $("#reminderToggle").checked = reminderSettings.enabled;
      $("#startTime").value = reminderSettings.start;
      $("#endTime").value = reminderSettings.end;
      $("#interval").value = String(reminderSettings.interval);
      $("#reminderStatus").textContent = reminderSettings.enabled ? "Kamu akan diingatkan" : "Pengingat sedang nonaktif";
      renderSchedule();
      showToast(error.message || "Jadwal pengingat tidak dapat disimpan.");
    }
  });
  $$(".article-read").forEach(button => button.addEventListener("click", () => {
    const article = articles[button.dataset.article];
    if (!article) return;
    const dialog = document.createElement("div");
    dialog.className = "modal-backdrop open";
    dialog.setAttribute("role", "presentation");
    dialog.innerHTML = `<article class="modal-card article-dialog" role="dialog" aria-modal="true" aria-label="${escapeHtml(article.title)}"><button class="modal-close" aria-label="Tutup"><i class="fa-solid fa-xmark"></i></button><div class="modal-brand"><span class="brand-mark"><i class="fa-solid fa-droplet"></i></span><span>HYDROCARE · HEALTH EDUCATION</span></div><h2>${escapeHtml(article.title)}</h2><div class="article-modal-copy">${article.body}</div><p class="modal-disclaimer">Informasi edukasi umum, bukan pengganti konsultasi tenaga kesehatan.</p></article>`;
    document.body.append(dialog);
    document.body.style.overflow = "hidden";
    const close = () => {
      dialog.remove();
      document.body.style.overflow = "";
      button.focus();
    };
    $(".modal-close", dialog).addEventListener("click", close);
    dialog.addEventListener("click", event => {
      if (event.target === dialog) close();
    });
    const escapeHandler = event => {
      if (event.key === "Escape") {
        close();
        document.removeEventListener("keydown", escapeHandler);
      }
    };
    document.addEventListener("keydown", escapeHandler);
  }));
})();