/* ========================================================
   CORTE CERTO - FRONTEND JAVASCRIPT APPLICATION
   ======================================================== */

// Global State
const state = {
  services: [],
  barbers: [],
  selectedService: null,
  selectedBarber: { id: 'any', name: 'Qualquer Profissional', title: 'Mais rápido disponível' },
  selectedDate: null,
  selectedSlot: null,
  currentStep: 1,
  activeCategory: 'all',
  authToken: localStorage.getItem('cc_auth_token') || null,
  currentUser: JSON.parse(localStorage.getItem('cc_user') || 'null'),
  rescheduleTarget: null
};

// Initialization
document.addEventListener('DOMContentLoaded', () => {
  initDateList();
  fetchServices();
  fetchBarbers();
  setupPhoneMask();
  checkExistingAuth();
});

// Toast notification helper
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <span>${type === 'success' ? '✅' : type === 'error' ? '⚠️' : 'ℹ️'}</span>
    <span>${message}</span>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// Format currency
function formatBRL(value) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

// Format Phone Mask: (99) 99999-9999
function setupPhoneMask() {
  const phoneInputs = [document.getElementById('client-phone')];
  phoneInputs.forEach(input => {
    if (!input) return;
    input.addEventListener('input', (e) => {
      let x = e.target.value.replace(/\D/g, '').match(/(\d{0,2})(\d{0,5})(\d{0,4})/);
      e.target.value = !x[2] ? x[1] : '(' + x[1] + ') ' + x[2] + (x[3] ? '-' + x[3] : '');
    });
  });
}

// Tab Switching
function switchTab(tabName) {
  // Update header buttons
  document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
  const activeBtn = document.getElementById(`nav-${tabName}`);
  if (activeBtn) activeBtn.classList.add('active');

  // Hide all sections
  document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));

  // Show target section
  const target = document.getElementById(`view-${tabName}`);
  if (target) {
    target.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (tabName === 'admin-panel') {
    if (state.authToken && state.currentUser) {
      showAdminDashboard();
    } else {
      showAdminLogin();
    }
  }

  if (tabName === 'services-view') {
    renderFullServicesCatalog();
  }
}

// ----------------------------------------------------
// Step Wizard Logic (Agendamento)
// ----------------------------------------------------
function goToStep(step) {
  if (step > state.currentStep) {
    if (state.currentStep === 1 && !state.selectedService) {
      return showToast('Selecione um serviço primeiro para continuar', 'error');
    }
    if (state.currentStep === 2 && !state.selectedBarber) {
      return showToast('Selecione um barbeiro para continuar', 'error');
    }
    if (state.currentStep === 3 && !state.selectedSlot) {
      return showToast('Selecione um horário disponível para continuar', 'error');
    }
  }

  state.currentStep = step;

  // Update step indicator
  for (let i = 1; i <= 5; i++) {
    const node = document.getElementById(`step-node-${i}`);
    const connector = document.getElementById(`connector-${i}`);
    const panel = document.getElementById(`step-panel-${i}`);

    if (node) {
      node.classList.remove('active', 'completed');
      if (i === step) node.classList.add('active');
      else if (i < step) node.classList.add('completed');
    }

    if (connector) {
      if (i < step) connector.classList.add('completed');
      else connector.classList.remove('completed');
    }

    if (panel) {
      panel.classList.remove('active');
      if (i === step) panel.classList.add('active');
    }
  }

  if (step === 3) {
    updateStep3Summary();
    loadAvailableSlots();
  }

  if (step === 4) {
    updateStep4Summary();
  }

  window.scrollTo({ top: 180, behavior: 'smooth' });
}

function validateStep1() {
  if (!state.selectedService) {
    showToast('Por favor selecione um serviço', 'error');
    return;
  }
  goToStep(2);
}

function validateStep2() {
  if (!state.selectedBarber) {
    showToast('Por favor selecione um barbeiro', 'error');
    return;
  }
  goToStep(3);
}

function validateStep3() {
  if (!state.selectedSlot) {
    showToast('Por favor selecione um horário disponível', 'error');
    return;
  }
  goToStep(4);
}

// ----------------------------------------------------
// Data Fetching: Services & Barbers
// ----------------------------------------------------
async function fetchServices() {
  try {
    const res = await fetch('/api/services');
    state.services = await res.json();
    renderServicesCards();
  } catch (err) {
    console.error('Erro ao carregar serviços:', err);
    showToast('Erro ao carregar lista de serviços', 'error');
  }
}

async function fetchBarbers() {
  try {
    const res = await fetch('/api/barbers');
    state.barbers = await res.json();
    renderBarbersCards();
  } catch (err) {
    console.error('Erro ao carregar barbeiros:', err);
  }
}

// Render Services in Wizard Step 1
function renderServicesCards() {
  const container = document.getElementById('services-cards-container');
  if (!container) return;

  const filtered = state.activeCategory === 'all'
    ? state.services
    : state.services.filter(s => s.category === state.activeCategory);

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">Nenhum serviço encontrado nesta categoria.</div>`;
    return;
  }

  container.innerHTML = filtered.map(s => {
    const isSelected = state.selectedService && state.selectedService.id === s.id;
    return `
      <div class="service-card ${isSelected ? 'selected' : ''}" onclick="selectService(${s.id})">
        <div class="service-top">
          <h3 class="service-name">${s.name}</h3>
          <span class="service-price">${formatBRL(s.price)}</span>
        </div>
        <p class="service-desc">${s.description || 'Atendimento profissional personalizado.'}</p>
        <div class="service-meta">
          <span class="service-duration">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
            ${s.duration_minutes} minutos
          </span>
          <div class="select-indicator">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function filterServices(category, btnElement) {
  state.activeCategory = category;
  document.querySelectorAll('#service-categories .pill-btn').forEach(btn => btn.classList.remove('active'));
  if (btnElement) btnElement.classList.add('active');
  renderServicesCards();
}

function selectService(serviceId) {
  state.selectedService = state.services.find(s => s.id === serviceId);
  renderServicesCards();
  document.getElementById('btn-next-step-1').removeAttribute('disabled');
}

// Render Barbers in Wizard Step 2
function renderBarbersCards() {
  const container = document.getElementById('barbers-cards-container');
  if (!container) return;

  const isAnySelected = state.selectedBarber && state.selectedBarber.id === 'any';

  let html = `
    <div class="barber-card ${isAnySelected ? 'selected' : ''}" onclick="selectBarber('any')">
      <div class="logo-icon small" style="width:70px; height:70px; border-radius:50%; margin-bottom:1rem;">
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M22 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
      </div>
      <h3 class="barber-name">Qualquer Profissional</h3>
      <span class="barber-title">Mais Rápido Disponível</span>
      <span class="barber-rating">★ Mais flexibilidade de horários</span>
      <p class="barber-bio">Deixe nosso sistema escolher o primeiro barbeiro com horário livre para o seu serviço.</p>
    </div>
  `;

  html += state.barbers.map(b => {
    const isSelected = state.selectedBarber && state.selectedBarber.id === b.id;
    return `
      <div class="barber-card ${isSelected ? 'selected' : ''}" onclick="selectBarber(${b.id})">
        <img src="${b.photo}" alt="${b.name}" class="barber-photo">
        <h3 class="barber-name">${b.name}</h3>
        <span class="barber-title">${b.title}</span>
        <span class="barber-rating">★ ${b.rating.toFixed(2)} Avaliação</span>
        <p class="barber-bio">${b.bio || 'Especialista em visagismo e atendimento masculino premium.'}</p>
      </div>
    `;
  }).join('');

  container.innerHTML = html;
}

function selectBarber(barberId) {
  if (barberId === 'any') {
    state.selectedBarber = { id: 'any', name: 'Qualquer Profissional', title: 'Mais rápido disponível' };
  } else {
    state.selectedBarber = state.barbers.find(b => b.id === barberId);
  }
  renderBarbersCards();
}

// ----------------------------------------------------
// Step 3: Date & Time Picker
// ----------------------------------------------------
function initDateList() {
  const container = document.getElementById('date-scroll-list');
  if (!container) return;

  const daysOfWeek = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

  const today = new Date();
  let html = '';

  for (let i = 0; i < 14; i++) {
    const d = new Date();
    d.setDate(today.getDate() + i);

    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const dateStr = `${year}-${month}-${day}`;

    const dayName = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : daysOfWeek[d.getDay()];
    const isSelected = i === 0;

    if (isSelected) state.selectedDate = dateStr;

    html += `
      <div class="date-chip ${isSelected ? 'selected' : ''}" data-date="${dateStr}" onclick="selectDate('${dateStr}', this)">
        <span class="date-chip-dayname">${dayName}</span>
        <span class="date-chip-number">${day}</span>
        <span class="date-chip-month">${months[d.getMonth()]}</span>
      </div>
    `;
  }

  container.innerHTML = html;
}

function selectDate(dateStr, element) {
  state.selectedDate = dateStr;
  state.selectedSlot = null;
  document.getElementById('btn-next-step-3').setAttribute('disabled', 'true');

  document.querySelectorAll('.date-chip').forEach(el => el.classList.remove('selected'));
  if (element) element.classList.add('selected');

  loadAvailableSlots();
}

function updateStep3Summary() {
  const infoEl = document.getElementById('step3-selected-info');
  if (infoEl && state.selectedService && state.selectedBarber) {
    infoEl.innerHTML = `
      <span class="badge badge-gold">
        ✂️ ${state.selectedService.name} (${formatBRL(state.selectedService.price)}) • 🧔 ${state.selectedBarber.name}
      </span>
    `;
  }
}

async function loadAvailableSlots() {
  const container = document.getElementById('slots-grid-container');
  if (!container || !state.selectedDate || !state.selectedService) return;

  container.innerHTML = `<div class="loading-spinner" style="grid-column: 1/-1; text-align:center; padding:1.5rem; color:var(--text-muted);">Buscando horários disponíveis em tempo real...</div>`;

  try {
    const barberParam = state.selectedBarber ? state.selectedBarber.id : 'any';
    const res = await fetch(`/api/available-slots?date=${state.selectedDate}&barberId=${barberParam}&serviceId=${state.selectedService.id}`);
    const data = await res.json();

    if (!data.slots || data.slots.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column: 1/-1;">
          <p>A barbearia está fechada nesta data ou todos os horários estão esgotados.</p>
          <span style="font-size:0.8rem; color:var(--text-dim); margin-top:0.4rem; display:block;">Por favor, selecione outro dia no carrossel acima.</span>
        </div>
      `;
      return;
    }

    container.innerHTML = data.slots.map(s => {
      const isSelected = state.selectedSlot === s.time;
      if (!s.available) {
        return `
          <button class="slot-btn disabled" disabled title="Horário já ocupado ou indisponível">
            <span>${s.time}</span>
            <span class="slot-subtext">Ocupado</span>
          </button>
        `;
      }
      return `
        <button class="slot-btn available ${isSelected ? 'selected' : ''}" onclick="selectSlot('${s.time}')">
          <span>${s.time}</span>
          <span class="slot-subtext">Livre</span>
        </button>
      `;
    }).join('');

  } catch (err) {
    console.error('Erro ao buscar horários:', err);
    container.innerHTML = `<div class="empty-state" style="grid-column: 1/-1;">Erro ao carregar horários. Verifique a conexão com o servidor.</div>`;
  }
}

function selectSlot(timeStr) {
  state.selectedSlot = timeStr;
  document.querySelectorAll('.slot-btn').forEach(btn => btn.classList.remove('selected'));
  event.currentTarget.classList.add('selected');
  document.getElementById('btn-next-step-3').removeAttribute('disabled');
}

// ----------------------------------------------------
// Step 4: Client Info & Submit
// ----------------------------------------------------
function updateStep4Summary() {
  if (!state.selectedService || !state.selectedBarber || !state.selectedDate || !state.selectedSlot) return;

  document.getElementById('sum-service-name').textContent = state.selectedService.name;
  document.getElementById('sum-barber-name').textContent = state.selectedBarber.name;

  const [y, m, d] = state.selectedDate.split('-');
  document.getElementById('sum-date').textContent = `${d}/${m}/${y}`;
  document.getElementById('sum-time').textContent = state.selectedSlot;
  document.getElementById('sum-duration').textContent = `${state.selectedService.duration_minutes} min`;
  document.getElementById('sum-total-price').textContent = formatBRL(state.selectedService.price);
}

async function submitBooking() {
  const name = document.getElementById('client-name').value.trim();
  const phone = document.getElementById('client-phone').value.trim();
  const email = document.getElementById('client-email').value.trim();
  const preferences = document.getElementById('client-preferences').value.trim();
  const notes = document.getElementById('client-notes').value.trim();

  if (!name) {
    showToast('Por favor, informe seu nome completo', 'error');
    document.getElementById('client-name').focus();
    return;
  }

  if (!phone || phone.length < 14) {
    showToast('Informe um número de WhatsApp/telefone válido', 'error');
    document.getElementById('client-phone').focus();
    return;
  }

  const payload = {
    clientName: name,
    clientPhone: phone,
    clientEmail: email,
    clientPreferences: preferences,
    serviceId: state.selectedService.id,
    barberId: state.selectedBarber.id,
    appointmentDate: state.selectedDate,
    startTime: state.selectedSlot,
    notes: notes
  };

  const submitBtn = document.getElementById('btn-submit-booking');
  submitBtn.setAttribute('disabled', 'true');
  submitBtn.innerHTML = `Gravando Agendamento...`;

  try {
    const res = await fetch('/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Erro ao efetuar agendamento');
    }

    // Success! Show Step 5
    renderConfirmationScreen(data);
    goToStep(5);
    showToast('Agendamento confirmado com sucesso!', 'success');

  } catch (err) {
    console.error('Falha no agendamento:', err);
    showToast(err.message, 'error');
    submitBtn.removeAttribute('disabled');
    submitBtn.innerHTML = `Confirmar Agendamento`;
  }
}

// Render Step 5 (Success + Integrations)
function renderConfirmationScreen(result) {
  const { appointment, client, service, barber, integrations } = result;

  document.getElementById('confirmed-booking-code').textContent = appointment.code;

  const [y, m, d] = appointment.appointmentDate.split('-');
  const formattedDate = `${d}/${m}/${y}`;

  document.getElementById('confirmed-details-box').innerHTML = `
    <div class="summary-line"><span class="summary-label">Cliente:</span><span class="summary-val">${client.name}</span></div>
    <div class="summary-line"><span class="summary-label">Telefone:</span><span class="summary-val">${client.phone}</span></div>
    <div class="summary-line"><span class="summary-label">Serviço:</span><span class="summary-val">${service.name} (${formatBRL(service.price)})</span></div>
    <div class="summary-line"><span class="summary-label">Barbeiro:</span><span class="summary-val">${barber.name}</span></div>
    <div class="summary-line"><span class="summary-label">Data & Horário:</span><span class="summary-val">${formattedDate} às ${appointment.startTime}</span></div>
    <div class="summary-line"><span class="summary-label">Local:</span><span class="summary-val">Barbearia Corte Certo - Av. Paulista, 1000</span></div>
  `;

  // Setup integration links
  const btnWhatsApp = document.getElementById('btn-open-whatsapp');
  btnWhatsApp.href = integrations.whatsappUrl;

  const btnGoogle = document.getElementById('btn-add-google-calendar');
  btnGoogle.href = integrations.googleCalendarUrl;

  const btnIcs = document.getElementById('btn-download-ics');
  btnIcs.href = integrations.icsDownloadUrl;
}

function resetBookingWizard() {
  state.selectedService = null;
  state.selectedBarber = { id: 'any', name: 'Qualquer Profissional', title: 'Mais rápido disponível' };
  state.selectedSlot = null;
  document.getElementById('client-name').value = '';
  document.getElementById('client-phone').value = '';
  document.getElementById('client-email').value = '';
  document.getElementById('client-preferences').value = '';
  document.getElementById('client-notes').value = '';

  renderServicesCards();
  renderBarbersCards();
  goToStep(1);
}

// ----------------------------------------------------
// View 2: Meus Agendamentos (Lookup, Cancel, Reschedule)
// ----------------------------------------------------
function quickFillLookup(val) {
  document.getElementById('lookup-query').value = val;
  performClientLookup();
}

async function performClientLookup() {
  const query = document.getElementById('lookup-query').value.trim();
  if (!query) {
    showToast('Digite seu telefone ou código de agendamento', 'error');
    return;
  }

  const container = document.getElementById('client-appointments-list');
  container.innerHTML = `<div class="loading-spinner">Buscando agendamentos...</div>`;

  try {
    const res = await fetch(`/api/appointments/lookup?query=${encodeURIComponent(query)}`);
    const appts = await res.json();

    if (!appts || appts.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>Nenhum agendamento encontrado</h3>
          <p>Não encontramos agendamentos com "${query}". Verifique se digitou o telefone ou código corretamente.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = appts.map(a => {
      const [y, m, d] = a.appointment_date.split('-');
      const formattedDate = `${d}/${m}/${y}`;

      const statusBadge = a.status === 'confirmed'
        ? `<span class="badge badge-success">Confirmado</span>`
        : a.status === 'completed'
        ? `<span class="badge badge-gold">Concluído</span>`
        : `<span class="badge badge-danger">Cancelado</span>`;

      return `
        <div class="appointment-item-card">
          <div class="appt-left">
            <img src="${a.barber_photo || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80'}" class="appt-barber-img" alt="${a.barber_name}">
            <div class="appt-info-block">
              <h3>${a.service_name} com ${a.barber_name}</h3>
              <div class="appt-details-row">
                <span>📅 ${formattedDate}</span>
                <span>⏰ ${a.start_time} às ${a.end_time}</span>
                <span>💰 ${formatBRL(a.total_price)}</span>
                <span>🔖 Código: <strong>#${a.code}</strong></span>
                <span>${statusBadge}</span>
              </div>
            </div>
          </div>
          <div class="appt-actions">
            ${a.status === 'confirmed' ? `
              <button class="btn btn-sm btn-gold" onclick="openRescheduleModal(${a.id}, '${a.code}', '${a.service_name}', ${a.barber_id})">
                Remarcar
              </button>
              <button class="btn btn-sm btn-outline" onclick="cancelAppointment(${a.id}, '${a.code}')">
                Cancelar
              </button>
            ` : ''}
            <a href="/api/appointments/${a.id}/ics" class="btn btn-sm btn-secondary" title="Baixar para Calendário">
              🗓️ .ICS
            </a>
          </div>
        </div>
      `;
    }).join('');

  } catch (err) {
    console.error('Erro na busca:', err);
    container.innerHTML = `<div class="empty-state">Erro ao consultar agendamentos.</div>`;
  }
}

async function cancelAppointment(id, code) {
  const reason = prompt(`Deseja realmente cancelar o agendamento #${code}?\nInforme o motivo (opcional):`, 'Imprevisto pessoal');
  if (reason === null) return; // user cancelled prompt

  try {
    const res = await fetch(`/api/appointments/${id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao cancelar');

    showToast('Agendamento cancelado com sucesso. Notificação gerada.', 'info');
    performClientLookup();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Reschedule Modal Logic
function openRescheduleModal(id, code, serviceName, barberId) {
  state.rescheduleTarget = { id, code, serviceName, barberId };
  document.getElementById('resched-code').textContent = '#' + code;

  // Set default tomorrow date
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];
  document.getElementById('resched-date').value = tomorrowStr;

  document.getElementById('reschedule-modal').style.display = 'flex';
  loadRescheduleSlots();
}

function closeRescheduleModal() {
  document.getElementById('reschedule-modal').style.display = 'none';
  state.rescheduleTarget = null;
}

async function loadRescheduleSlots() {
  if (!state.rescheduleTarget) return;
  const date = document.getElementById('resched-date').value;
  const select = document.getElementById('resched-time');
  select.innerHTML = `<option value="">Buscando horários...</option>`;

  try {
    const res = await fetch(`/api/available-slots?date=${date}&barberId=${state.rescheduleTarget.barberId}`);
    const data = await res.json();

    const freeSlots = (data.slots || []).filter(s => s.available);
    if (freeSlots.length === 0) {
      select.innerHTML = `<option value="">Nenhum horário livre nesta data</option>`;
      return;
    }

    select.innerHTML = freeSlots.map(s => `<option value="${s.time}">${s.time}</option>`).join('');
  } catch (err) {
    select.innerHTML = `<option value="">Erro ao carregar horários</option>`;
  }
}

async function submitReschedule() {
  if (!state.rescheduleTarget) return;
  const newDate = document.getElementById('resched-date').value;
  const newTime = document.getElementById('resched-time').value;

  if (!newDate || !newTime) {
    return showToast('Selecione a data e o novo horário', 'error');
  }

  try {
    const res = await fetch(`/api/appointments/${state.rescheduleTarget.id}/reschedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        newDate,
        newStartTime: newTime,
        newBarberId: state.rescheduleTarget.barberId
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao remarcar');

    showToast('Agendamento remarcado com sucesso!', 'success');
    closeRescheduleModal();
    performClientLookup();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ----------------------------------------------------
// View 3: Full Services Catalog
// ----------------------------------------------------
function renderFullServicesCatalog() {
  const container = document.getElementById('full-services-catalog');
  if (!container) return;

  container.innerHTML = state.services.map(s => `
    <div class="service-card" onclick="startBookingWithService(${s.id})">
      <div class="service-top">
        <h3 class="service-name">${s.name}</h3>
        <span class="service-price">${formatBRL(s.price)}</span>
      </div>
      <p class="service-desc">${s.description || 'Atendimento com visagismo e produtos de primeira linha.'}</p>
      <div class="service-meta">
        <span class="service-duration">⏱️ ${s.duration_minutes} min • Categoria: ${s.category}</span>
        <button class="btn btn-sm btn-gold">Agendar Este</button>
      </div>
    </div>
  `).join('');
}

function startBookingWithService(serviceId) {
  switchTab('booking');
  selectService(serviceId);
  goToStep(2);
}

// ----------------------------------------------------
// View 4: Admin / Staff Portal
// ----------------------------------------------------
function checkExistingAuth() {
  if (state.authToken && state.currentUser) {
    document.getElementById('nav-admin-label').textContent = state.currentUser.name.split(' ')[0] + ' (Painel)';
  }
}

function fillLogin(email, pass) {
  document.getElementById('login-email').value = email;
  document.getElementById('login-password').value = pass;
}

async function handleAdminLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errorEl = document.getElementById('login-error-msg');

  errorEl.style.display = 'none';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falha no login');

    state.authToken = data.token;
    state.currentUser = data.user;
    localStorage.setItem('cc_auth_token', data.token);
    localStorage.setItem('cc_user', JSON.stringify(data.user));

    checkExistingAuth();
    showAdminDashboard();
    showToast(`Bem-vindo, ${data.user.name}!`, 'success');

  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.style.display = 'block';
  }
}

function handleLogout() {
  state.authToken = null;
  state.currentUser = null;
  localStorage.removeItem('cc_auth_token');
  localStorage.removeItem('cc_user');
  document.getElementById('nav-admin-label').textContent = 'Painel Barbeiro / Admin';
  showAdminLogin();
  showToast('Sessão encerrada', 'info');
}

function showAdminLogin() {
  document.getElementById('admin-login-container').style.display = 'block';
  document.getElementById('admin-dashboard-container').style.display = 'none';
}

function showAdminDashboard() {
  document.getElementById('admin-login-container').style.display = 'none';
  document.getElementById('admin-dashboard-container').style.display = 'flex';

  document.getElementById('admin-user-name').textContent = state.currentUser.name;
  document.getElementById('admin-user-role').textContent = state.currentUser.role === 'admin' ? 'Administrador Geral' : 'Barbeiro Profissional';

  const initials = state.currentUser.name.split(' ').map(n => n[0]).slice(0, 2).join('');
  document.getElementById('admin-user-avatar').textContent = initials;

  loadAdminDashboard();
  populateBarberFilter();
}

function switchAdminTab(tab) {
  document.querySelectorAll('.admin-tab-btn').forEach(btn => btn.classList.remove('active'));
  document.getElementById(`atab-${tab}`).classList.add('active');

  document.querySelectorAll('.admin-subcontent').forEach(c => c.classList.remove('active'));
  document.getElementById(`asub-${tab}`).classList.add('active');

  if (tab === 'agenda') loadAdminDashboard();
  if (tab === 'all-appts') loadAllAdminAppointments();
  if (tab === 'clients') loadAdminClients();
  if (tab === 'services') loadAdminServices();
  if (tab === 'blocks') loadBlockedSlots();
  if (tab === 'notifications') loadAdminNotifications();
}

async function loadAdminDashboard() {
  try {
    const res = await fetch('/api/admin/dashboard', {
      headers: { 'Authorization': `Bearer ${state.authToken}` }
    });
    if (res.status === 401) return handleLogout();

    const data = await res.json();
    document.getElementById('kpi-today-total').textContent = data.metrics.todayTotal;
    document.getElementById('kpi-today-confirmed').textContent = data.metrics.todayConfirmed;
    document.getElementById('kpi-today-completed').textContent = data.metrics.todayCompleted;
    document.getElementById('kpi-revenue').textContent = formatBRL(data.metrics.revenue);

    renderTodayAppointmentsTable(data.todayAppointments);

  } catch (err) {
    console.error('Erro dashboard:', err);
  }
}

function renderTodayAppointmentsTable(list) {
  const tbody = document.getElementById('today-appointments-tbody');
  if (!tbody) return;

  if (!list || list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:2rem; color:var(--text-dim);">Nenhum agendamento marcado para hoje.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(a => {
    const statusBadge = a.status === 'confirmed'
      ? `<span class="badge badge-success">Confirmado</span>`
      : a.status === 'completed'
      ? `<span class="badge badge-gold">Concluído</span>`
      : `<span class="badge badge-danger">Cancelado</span>`;

    return `
      <tr>
        <td><strong>${a.start_time}</strong> - ${a.end_time}</td>
        <td><code>#${a.code}</code></td>
        <td>
          <strong>${a.client_name}</strong>
          ${a.preferences ? `<div style="font-size:0.75rem; color:var(--text-dim);">${a.preferences}</div>` : ''}
        </td>
        <td>${a.client_phone}</td>
        <td>${a.service_name}</td>
        <td>${a.barber_name}</td>
        <td>${statusBadge}</td>
        <td>
          ${a.status === 'confirmed' ? `
            <button class="btn btn-sm btn-gold" onclick="updateAppointmentStatus(${a.id}, 'completed')">Concluir</button>
            <button class="btn btn-sm btn-outline" onclick="updateAppointmentStatus(${a.id}, 'cancelled')">Cancelar</button>
          ` : `<span style="color:var(--text-dim); font-size:0.8rem;">Finalizado</span>`}
        </td>
      </tr>
    `;
  }).join('');
}

async function updateAppointmentStatus(id, status) {
  try {
    const res = await fetch(`/api/admin/appointments/${id}/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.authToken}`
      },
      body: JSON.stringify({ status })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    showToast(`Status atualizado para ${status}`, 'success');
    loadAdminDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function populateBarberFilter() {
  const selectFilter = document.getElementById('filter-barber');
  const selectBlock = document.getElementById('block-barber-id');

  if (selectFilter) {
    selectFilter.innerHTML = '<option value="">Todos Barbeiros</option>' +
      state.barbers.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
  }

  if (selectBlock) {
    selectBlock.innerHTML = '<option value="">Toda a Barbearia (Geral)</option>' +
      state.barbers.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
  }
}

async function loadAllAdminAppointments() {
  const date = document.getElementById('filter-date').value;
  const status = document.getElementById('filter-status').value;
  const barberId = document.getElementById('filter-barber').value;

  const tbody = document.getElementById('all-appointments-tbody');
  tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:1.5rem;">Carregando histórico...</td></tr>`;

  try {
    const params = new URLSearchParams();
    if (date) params.append('date', date);
    if (status) params.append('status', status);
    if (barberId) params.append('barberId', barberId);

    const res = await fetch(`/api/admin/appointments?${params.toString()}`, {
      headers: { 'Authorization': `Bearer ${state.authToken}` }
    });
    const list = await res.json();

    if (!list || list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:2rem; color:var(--text-dim);">Nenhum agendamento encontrado com os filtros selecionados.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(a => {
      const [y, m, d] = a.appointment_date.split('-');
      const formattedDate = `${d}/${m}/${y}`;
      const statusBadge = a.status === 'confirmed'
        ? `<span class="badge badge-success">Confirmado</span>`
        : a.status === 'completed'
        ? `<span class="badge badge-gold">Concluído</span>`
        : `<span class="badge badge-danger">Cancelado</span>`;

      return `
        <tr>
          <td>${formattedDate} às ${a.start_time}</td>
          <td><code>#${a.code}</code></td>
          <td>${a.client_name}</td>
          <td>${a.client_phone}</td>
          <td>${a.service_name}</td>
          <td>${a.barber_name}</td>
          <td>${formatBRL(a.total_price)}</td>
          <td>${statusBadge}</td>
          <td>
            ${a.status === 'confirmed' ? `
              <button class="btn btn-sm btn-gold" onclick="updateAppointmentStatus(${a.id}, 'completed')">Concluir</button>
              <button class="btn btn-sm btn-outline" onclick="updateAppointmentStatus(${a.id}, 'cancelled')">Cancelar</button>
            ` : '-'}
          </td>
        </tr>
      `;
    }).join('');

  } catch (err) {
    console.error(err);
  }
}

function clearAdminFilters() {
  document.getElementById('filter-date').value = '';
  document.getElementById('filter-status').value = '';
  document.getElementById('filter-barber').value = '';
  loadAllAdminAppointments();
}

async function loadAdminClients() {
  const tbody = document.getElementById('clients-tbody');
  tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;">Carregando clientes...</td></tr>`;

  try {
    const res = await fetch('/api/admin/clients', {
      headers: { 'Authorization': `Bearer ${state.authToken}` }
    });
    const clients = await res.json();

    if (!clients || clients.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;">Nenhum cliente cadastrado.</td></tr>`;
      return;
    }

    tbody.innerHTML = clients.map(c => `
      <tr>
        <td><strong>${c.name}</strong></td>
        <td>${c.phone}</td>
        <td>${c.email || '-'}</td>
        <td>${c.preferences || 'Nenhuma preferência registrada'}</td>
        <td><span class="badge badge-gold">${c.total_appointments} agendamentos</span></td>
        <td>${c.last_visit ? c.last_visit.split('-').reverse().join('/') : '-'}</td>
      </tr>
    `).join('');

  } catch (err) {
    console.error(err);
  }
}

async function loadAdminServices() {
  const tbody = document.getElementById('admin-services-tbody');
  await fetchServices();

  tbody.innerHTML = state.services.map(s => `
    <tr>
      <td><strong>${s.name}</strong><br><small style="color:var(--text-dim);">${s.description || ''}</small></td>
      <td><span class="badge badge-gold">${s.category}</span></td>
      <td>${s.duration_minutes} min</td>
      <td><strong>${formatBRL(s.price)}</strong></td>
      <td>
        <button class="btn btn-sm btn-outline" onclick="editServiceModal(${s.id})">Editar</button>
        <button class="btn btn-sm btn-danger" style="color:var(--danger);" onclick="deleteService(${s.id})">Excluir</button>
      </td>
    </tr>
  `).join('');
}

function openNewServiceModal() {
  document.getElementById('service-modal-title').textContent = 'Novo Serviço';
  document.getElementById('service-form-id').value = '';
  document.getElementById('service-form-name').value = '';
  document.getElementById('service-form-desc').value = '';
  document.getElementById('service-form-duration').value = '30';
  document.getElementById('service-form-price').value = '45.00';
  document.getElementById('service-modal').style.display = 'flex';
}

function editServiceModal(id) {
  const s = state.services.find(item => item.id === id);
  if (!s) return;
  document.getElementById('service-modal-title').textContent = 'Editar Serviço';
  document.getElementById('service-form-id').value = s.id;
  document.getElementById('service-form-name').value = s.name;
  document.getElementById('service-form-desc').value = s.description || '';
  document.getElementById('service-form-duration').value = s.duration_minutes;
  document.getElementById('service-form-price').value = s.price;
  document.getElementById('service-form-cat').value = s.category || 'Geral';
  document.getElementById('service-modal').style.display = 'flex';
}

function closeServiceModal() {
  document.getElementById('service-modal').style.display = 'none';
}

async function submitServiceForm() {
  const id = document.getElementById('service-form-id').value;
  const name = document.getElementById('service-form-name').value.trim();
  const description = document.getElementById('service-form-desc').value.trim();
  const duration_minutes = Number(document.getElementById('service-form-duration').value);
  const price = Number(document.getElementById('service-form-price').value);
  const category = document.getElementById('service-form-cat').value;

  if (!name || !price || !duration_minutes) {
    return showToast('Preencha os campos obrigatórios', 'error');
  }

  try {
    const res = await fetch('/api/services', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.authToken}`
      },
      body: JSON.stringify({ id: id ? Number(id) : undefined, name, description, duration_minutes, price, category })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    showToast(data.message || 'Serviço salvo com sucesso', 'success');
    closeServiceModal();
    loadAdminServices();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteService(id) {
  if (!confirm('Deseja realmente desativar este serviço?')) return;
  try {
    const res = await fetch(`/api/services/${id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${state.authToken}` }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    showToast('Serviço desativado', 'info');
    loadAdminServices();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Blocked slots
async function handleCreateBlockedSlot(e) {
  e.preventDefault();
  const barberId = document.getElementById('block-barber-id').value;
  const date = document.getElementById('block-date').value;
  const startTime = document.getElementById('block-start').value;
  const endTime = document.getElementById('block-end').value;
  const reason = document.getElementById('block-reason').value;

  try {
    const res = await fetch('/api/admin/blocked-slots', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.authToken}`
      },
      body: JSON.stringify({ barberId: barberId || null, date, startTime, endTime, reason })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    showToast('Bloqueio inserido com sucesso', 'success');
    document.getElementById('block-slot-form').reset();
    loadBlockedSlots();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadBlockedSlots() {
  const tbody = document.getElementById('blocked-slots-tbody');
  tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;">Carregando bloqueios...</td></tr>`;

  try {
    const res = await fetch('/api/admin/blocked-slots', {
      headers: { 'Authorization': `Bearer ${state.authToken}` }
    });
    const blocks = await res.json();

    if (!blocks || blocks.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--text-dim);">Nenhum bloqueio de agenda cadastrado.</td></tr>`;
      return;
    }

    tbody.innerHTML = blocks.map(b => {
      const [y, m, d] = b.date.split('-');
      return `
        <tr>
          <td>${d}/${m}/${y}</td>
          <td>${b.start_time} às ${b.end_time}</td>
          <td>${b.barber_name || 'Toda Barbearia'}</td>
          <td>${b.reason || '-'}</td>
          <td>
            <button class="btn btn-sm btn-outline" onclick="deleteBlockedSlot(${b.id})">Remover</button>
          </td>
        </tr>
      `;
    }).join('');

  } catch (err) {
    console.error(err);
  }
}

async function deleteBlockedSlot(id) {
  try {
    await fetch(`/api/admin/blocked-slots/${id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${state.authToken}` }
    });
    showToast('Bloqueio removido', 'info');
    loadBlockedSlots();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Notifications log
async function loadAdminNotifications() {
  const tbody = document.getElementById('notifications-tbody');
  tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;">Carregando notificações...</td></tr>`;

  try {
    const res = await fetch('/api/admin/notifications', {
      headers: { 'Authorization': `Bearer ${state.authToken}` }
    });
    const list = await res.json();

    if (!list || list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--text-dim);">Nenhuma notificação registrada.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(n => `
      <tr>
        <td style="font-size:0.8rem; white-space:nowrap;">${n.sent_at}</td>
        <td><span class="badge ${n.channel === 'whatsapp' ? 'badge-success' : 'badge-gold'}">${n.channel.toUpperCase()}</span></td>
        <td><code>${n.trigger_type}</code></td>
        <td><strong>${n.recipient}</strong></td>
        <td style="max-width:320px; font-size:0.82rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${n.message}">${n.message}</td>
        <td><span class="badge badge-success">${n.status}</span></td>
      </tr>
    `).join('');

  } catch (err) {
    console.error(err);
  }
}

async function triggerManualReminders() {
  try {
    const res = await fetch('/api/admin/trigger-reminders', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${state.authToken}` }
    });
    const data = await res.json();
    showToast(data.message || 'Lembretes verificados!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}
