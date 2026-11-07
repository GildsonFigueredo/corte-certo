const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, initDb, verifyPassword } = require('./database');

// Initialize database
initDb();

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

// In-memory session store (simple token -> user)
const sessions = new Map();

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

// Helper to format ISO date to minutes
function timeToMinutes(timeStr) {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(mins) {
  const h = Math.floor(mins / 60).toString().padStart(2, '0');
  const m = (mins % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
}

// Generate unique booking code
function generateBookingCode() {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `CC-${num}`;
}

// Parse request body
function parseJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1e6) { // 1MB limit
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error('Invalid JSON'));
      }
    });
  });
}

// Extract auth token
function getAuthUser(req) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.substring(7);
  const session = sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (session) sessions.delete(token);
    return null;
  }
  return session.user;
}

// Build Google Calendar template link
function buildGoogleCalendarUrl(appointment, service, barber) {
  const [year, month, day] = appointment.appointment_date.split('-');
  const [startH, startM] = appointment.start_time.split(':');
  const [endH, endM] = appointment.end_time.split(':');

  // Format YYYYMMDDTHHMMSS
  const startIso = `${year}${month}${day}T${startH}${startM}00`;
  const endIso = `${year}${month}${day}T${endH}${endM}00`;

  const title = encodeURIComponent(`Corte Certo: ${service.name} com ${barber.name}`);
  const details = encodeURIComponent(
    `Agendamento #${appointment.code}\nServiço: ${service.name} (R$ ${service.price.toFixed(2)})\nBarbeiro: ${barber.name}\nLocal: Barbearia Corte Certo - Av. Paulista, 1000\nObservações: ${appointment.notes || 'Nenhuma'}`
  );
  const location = encodeURIComponent('Barbearia Corte Certo - Av. Paulista, 1000');

  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${startIso}/${endIso}&details=${details}&location=${location}`;
}

// Generate .ics standard file content
function generateIcsContent(appointment, service, barber, client) {
  const [year, month, day] = appointment.appointment_date.split('-');
  const [startH, startM] = appointment.start_time.split(':');
  const [endH, endM] = appointment.end_time.split(':');

  const dtStart = `${year}${month}${day}T${startH}${startM}00`;
  const dtEnd = `${year}${month}${day}T${endH}${endM}00`;
  const now = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Corte Certo//Barbearia Agendamento//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:corte-certo-${appointment.code}@cortecerto.com`,
    `DTSTAMP:${now}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:Corte Certo: ${service.name} (${barber.name})`,
    `DESCRIPTION:Agendamento #${appointment.code}\\nCliente: ${client.name}\\nServiço: ${service.name}\\nBarbeiro: ${barber.name}\\nValor: R$ ${service.price.toFixed(2)}`,
    'LOCATION:Barbearia Corte Certo - Av. Paulista, 1000',
    'STATUS:CONFIRMED',
    'BEGIN:VALARM',
    'TRIGGER:-PT2H',
    'ACTION:DISPLAY',
    'DESCRIPTION:Lembrete: Seu horário na Barbearia Corte Certo é em 2 horas!',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
}

// Build WhatsApp Direct Message URL
function buildWhatsAppUrl(phone, message) {
  // Clean phone number: remove non-digits
  let cleanPhone = phone.replace(/\D/g, '');
  if (!cleanPhone.startsWith('55') && cleanPhone.length <= 11) {
    cleanPhone = '55' + cleanPhone;
  }
  return `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(message)}`;
}

// Check slot availability for a barber
function getAvailableSlots(barberId, dateStr, durationMinutes) {
  const dateObj = new Date(dateStr + 'T12:00:00');
  const dayOfWeek = dateObj.getDay();

  // Find barbers to check
  let barbers = [];
  if (barberId && barberId !== 'any') {
    const b = db.prepare('SELECT * FROM barbers WHERE id = ? AND active = 1').get(Number(barberId));
    if (b) barbers.push(b);
  } else {
    barbers = db.prepare('SELECT * FROM barbers WHERE active = 1').all();
  }

  if (barbers.length === 0) return [];

  // Default time boundaries across barbers
  const slotInterval = 30; // 30-minute stepping
  const daySlotsMap = new Map();

  for (const barber of barbers) {
    // Get working hours for this day of week
    const hours = db.prepare(`
      SELECT * FROM barber_working_hours
      WHERE barber_id = ? AND day_of_week = ? AND is_working = 1
    `).get(barber.id, dayOfWeek);

    if (!hours) continue; // Closed this day

    const workStart = timeToMinutes(hours.start_time);
    const workEnd = timeToMinutes(hours.end_time);
    const breakStart = hours.break_start ? timeToMinutes(hours.break_start) : null;
    const breakEnd = hours.break_end ? timeToMinutes(hours.break_end) : null;

    // Get active appointments for this barber on this date
    const appointments = db.prepare(`
      SELECT start_time, end_time FROM appointments
      WHERE barber_id = ? AND appointment_date = ? AND status IN ('confirmed', 'rescheduled')
    `).all(barber.id, dateStr);

    // Get blocked slots
    const blocked = db.prepare(`
      SELECT start_time, end_time, reason FROM blocked_slots
      WHERE (barber_id = ? OR barber_id IS NULL) AND date = ?
    `).all(barber.id, dateStr);

    // Check slot by slot
    for (let current = workStart; current + durationMinutes <= workEnd; current += slotInterval) {
      const slotTimeStr = minutesToTime(current);
      const slotEndStr = minutesToTime(current + durationMinutes);
      const slotStartMin = current;
      const slotEndMin = current + durationMinutes;

      // Check break
      let isBreak = false;
      if (breakStart !== null && breakEnd !== null) {
        if (slotStartMin < breakEnd && slotEndMin > breakStart) {
          isBreak = true;
        }
      }

      // Check appointment collision
      const hasConflict = appointments.some(appt => {
        const apptStart = timeToMinutes(appt.start_time);
        const apptEnd = timeToMinutes(appt.end_time);
        return slotStartMin < apptEnd && slotEndMin > apptStart;
      });

      // Check blocked collision
      const isBlocked = blocked.some(b => {
        const bStart = timeToMinutes(b.start_time);
        const bEnd = timeToMinutes(b.end_time);
        return slotStartMin < bEnd && slotEndMin > bStart;
      });

      const isFree = !isBreak && !hasConflict && !isBlocked;

      if (!daySlotsMap.has(slotTimeStr)) {
        daySlotsMap.set(slotTimeStr, {
          time: slotTimeStr,
          endTime: slotEndStr,
          available: false,
          availableBarbers: []
        });
      }

      const slotData = daySlotsMap.get(slotTimeStr);
      if (isFree) {
        slotData.available = true;
        slotData.availableBarbers.push({
          id: barber.id,
          name: barber.name,
          title: barber.title
        });
      }
    }
  }

  // Convert to sorted array
  const sortedSlots = Array.from(daySlotsMap.values()).sort((a, b) => {
    return timeToMinutes(a.time) - timeToMinutes(b.time);
  });

  return sortedSlots;
}

// Background Automated Reminder Engine (checks every 2 mins)
function checkAndSendReminders() {
  try {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const currentMins = now.getHours() * 60 + now.getMinutes();

    // Query active upcoming appointments for today or tomorrow
    const upcoming = db.prepare(`
      SELECT a.*, c.name as client_name, c.phone as client_phone, c.email as client_email,
             s.name as service_name, s.price as service_price,
             b.name as barber_name
      FROM appointments a
      JOIN clients c ON a.client_id = c.id
      JOIN services s ON a.service_id = s.id
      JOIN barbers b ON a.barber_id = b.id
      WHERE a.status = 'confirmed' AND a.appointment_date >= ?
      ORDER BY a.appointment_date ASC, a.start_time ASC
    `).all(todayStr);

    for (const appt of upcoming) {
      const apptDate = new Date(`${appt.appointment_date}T${appt.start_time}:00`);
      const diffMs = apptDate.getTime() - now.getTime();
      const diffHours = diffMs / (1000 * 60 * 60);

      // 1. Reminder 24 hours prior (between 23h and 25h)
      if (diffHours > 20 && diffHours <= 26) {
        const alreadySent = db.prepare(`
          SELECT id FROM notifications
          WHERE appointment_id = ? AND trigger_type = 'reminder_24h'
        `).get(appt.id);

        if (!alreadySent) {
          const msg = `⏰ Olá ${appt.client_name}! Lembramos que seu agendamento na Barbearia Corte Certo (${appt.service_name} com ${appt.barber_name}) está marcado para amanhã às ${appt.start_time}. Código: #${appt.code}. Para remarcar ou cancelar, acerte conosco!`;
          db.prepare(`
            INSERT INTO notifications (appointment_id, channel, trigger_type, recipient, message, status)
            VALUES (?, 'whatsapp', 'reminder_24h', ?, ?, 'sent')
          `).run(appt.id, appt.client_phone, msg);
          console.log(`[Auto-Reminder 24h] Disparado para ${appt.client_name} (#${appt.code})`);
        }
      }

      // 2. Reminder 2 hours prior (between 0.5h and 2.5h)
      if (diffHours > 0.5 && diffHours <= 2.5) {
        const alreadySent = db.prepare(`
          SELECT id FROM notifications
          WHERE appointment_id = ? AND trigger_type = 'reminder_2h'
        `).get(appt.id);

        if (!alreadySent) {
          const msg = `⚡ Olá ${appt.client_name}! Seu horário na Barbearia Corte Certo é daqui a pouco às ${appt.start_time} com ${appt.barber_name}. Estamos te esperando com um café especial! Código: #${appt.code}.`;
          db.prepare(`
            INSERT INTO notifications (appointment_id, channel, trigger_type, recipient, message, status)
            VALUES (?, 'whatsapp', 'reminder_2h', ?, ?, 'sent')
          `).run(appt.id, appt.client_phone, msg);
          console.log(`[Auto-Reminder 2h] Disparado para ${appt.client_name} (#${appt.code})`);
        }
      }
    }
  } catch (err) {
    console.error('Error in automated reminder check:', err);
  }
}

// Start background reminder worker
setInterval(checkAndSendReminders, 120000); // every 2 minutes

// HTTP Server
const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;
  const method = req.method;

  // Set CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  function json(data, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  }

  function error(message, status = 400) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: message }));
  }

  try {
    // ----------------------------------------------------
    // API: Services
    // ----------------------------------------------------
    if (pathname === '/api/services' && method === 'GET') {
      const services = db.prepare('SELECT * FROM services WHERE active = 1 ORDER BY id ASC').all();
      return json(services);
    }

    if (pathname === '/api/services' && method === 'POST') {
      const user = getAuthUser(req);
      if (!user || user.role !== 'admin') return error('Não autorizado', 401);

      const body = await parseJson(req);
      if (!body.name || !body.price || !body.duration_minutes) {
        return error('Nome, preço e duração são obrigatórios');
      }

      if (body.id) {
        // Update
        db.prepare(`
          UPDATE services
          SET name = ?, description = ?, duration_minutes = ?, price = ?, category = ?, icon = ?
          WHERE id = ?
        `).run(body.name, body.description || '', Number(body.duration_minutes), Number(body.price), body.category || 'Geral', body.icon || 'scissors', body.id);
        return json({ message: 'Serviço atualizado com sucesso' });
      } else {
        // Insert
        const resInsert = db.prepare(`
          INSERT INTO services (name, description, duration_minutes, price, category, icon)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(body.name, body.description || '', Number(body.duration_minutes), Number(body.price), body.category || 'Geral', body.icon || 'scissors');
        return json({ id: Number(resInsert.lastInsertRowid), message: 'Serviço criado com sucesso' }, 201);
      }
    }

    if (pathname.startsWith('/api/services/') && method === 'DELETE') {
      const user = getAuthUser(req);
      if (!user || user.role !== 'admin') return error('Não autorizado', 401);
      const serviceId = pathname.split('/')[3];
      db.prepare('UPDATE services SET active = 0 WHERE id = ?').run(Number(serviceId));
      return json({ message: 'Serviço desativado com sucesso' });
    }

    // ----------------------------------------------------
    // API: Barbers
    // ----------------------------------------------------
    if (pathname === '/api/barbers' && method === 'GET') {
      const barbers = db.prepare(`
        SELECT id, name, title, photo, rating, bio
        FROM barbers
        WHERE active = 1
        ORDER BY id ASC
      `).all();
      return json(barbers);
    }

    // ----------------------------------------------------
    // API: Available Slots Calculation
    // ----------------------------------------------------
    if (pathname === '/api/available-slots' && method === 'GET') {
      const date = urlObj.searchParams.get('date');
      const barberId = urlObj.searchParams.get('barberId') || 'any';
      const serviceId = urlObj.searchParams.get('serviceId');

      if (!date) return error('Parâmetro "date" é obrigatório (YYYY-MM-DD)');

      let durationMinutes = 30;
      if (serviceId) {
        const service = db.prepare('SELECT duration_minutes FROM services WHERE id = ?').get(Number(serviceId));
        if (service) durationMinutes = service.duration_minutes;
      }

      const slots = getAvailableSlots(barberId, date, durationMinutes);
      return json({ date, barberId, durationMinutes, slots });
    }

    // ----------------------------------------------------
    // API: Book Appointment
    // ----------------------------------------------------
    if (pathname === '/api/appointments' && method === 'POST') {
      const body = await parseJson(req);
      const {
        clientName,
        clientPhone,
        clientEmail,
        clientPreferences,
        serviceId,
        barberId,
        appointmentDate,
        startTime,
        notes
      } = body;

      if (!clientName || !clientPhone || !serviceId || !appointmentDate || !startTime) {
        return error('Preencha todos os campos obrigatórios (Nome, Telefone, Serviço, Data e Horário)');
      }

      // Check service
      const service = db.prepare('SELECT * FROM services WHERE id = ? AND active = 1').get(Number(serviceId));
      if (!service) return error('Serviço inválido ou indisponível', 404);

      const durationMinutes = service.duration_minutes;
      const startMins = timeToMinutes(startTime);
      const endMins = startMins + durationMinutes;
      const endTime = minutesToTime(endMins);

      // Determine barber
      let selectedBarberId = barberId;
      if (!selectedBarberId || selectedBarberId === 'any') {
        const availableSlots = getAvailableSlots('any', appointmentDate, durationMinutes);
        const currentSlot = availableSlots.find(s => s.time === startTime && s.available);
        if (!currentSlot || currentSlot.availableBarbers.length === 0) {
          return error('Nenhum barbeiro disponível para o horário selecionado', 409);
        }
        selectedBarberId = currentSlot.availableBarbers[0].id;
      } else {
        selectedBarberId = Number(selectedBarberId);
        // Verify collision
        const conflict = db.prepare(`
          SELECT id FROM appointments
          WHERE barber_id = ? AND appointment_date = ? AND status IN ('confirmed', 'rescheduled')
          AND NOT (end_time <= ? OR start_time >= ?)
        `).get(selectedBarberId, appointmentDate, startTime, endTime);

        if (conflict) {
          return error('Este horário acabou de ser reservado por outro cliente. Por favor escolha outro horário.', 409);
        }
      }

      const barber = db.prepare('SELECT * FROM barbers WHERE id = ?').get(selectedBarberId);
      if (!barber) return error('Barbeiro não encontrado', 404);

      // Upsert client
      let client = db.prepare('SELECT * FROM clients WHERE phone = ?').get(clientPhone.trim());
      if (client) {
        db.prepare(`
          UPDATE clients
          SET name = ?, email = COALESCE(?, email), preferences = COALESCE(?, preferences), notes = COALESCE(?, notes)
          WHERE id = ?
        `).run(clientName.trim(), clientEmail ? clientEmail.trim() : null, clientPreferences || null, notes || null, client.id);
        client = db.prepare('SELECT * FROM clients WHERE id = ?').get(client.id);
      } else {
        const clientRes = db.prepare(`
          INSERT INTO clients (name, phone, email, preferences, notes)
          VALUES (?, ?, ?, ?, ?)
        `).run(clientName.trim(), clientPhone.trim(), clientEmail ? clientEmail.trim() : '', clientPreferences || '', notes || '');
        client = db.prepare('SELECT * FROM clients WHERE id = ?').get(Number(clientRes.lastInsertRowid));
      }

      // Generate unique booking code
      let code = generateBookingCode();
      while (db.prepare('SELECT id FROM appointments WHERE code = ?').get(code)) {
        code = generateBookingCode();
      }

      // Create appointment
      const apptRes = db.prepare(`
        INSERT INTO appointments (
          code, client_id, barber_id, service_id, appointment_date, start_time, end_time, status, notes, total_price
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)
      `).run(code, client.id, barber.id, service.id, appointmentDate, startTime, endTime, notes || '', service.price);

      const appointmentId = Number(apptRes.lastInsertRowid);
      const appointment = db.prepare('SELECT * FROM appointments WHERE id = ?').get(appointmentId);

      // Create notification text
      const formattedDate = appointmentDate.split('-').reverse().join('/');
      const whatsappMessage = `✂️ *Barbearia Corte Certo - Agendamento Confirmado!*\n\nOlá, *${client.name}*!\nSeu horário foi agendado com sucesso:\n\n📅 *Data:* ${formattedDate}\n⏰ *Horário:* ${startTime} às ${endTime}\n💈 *Serviço:* ${service.name}\n🧔 *Barbeiro:* ${barber.name}\n💰 *Valor:* R$ ${service.price.toFixed(2)}\n🔖 *Código do Agendamento:* #${code}\n📍 *Local:* Av. Paulista, 1000 - Bela Vista\n\n_Para reagendar ou cancelar, use o código #${code} em nosso site ou fale conosco._`;

      // Log notifications
      db.prepare(`
        INSERT INTO notifications (appointment_id, channel, trigger_type, recipient, message, status)
        VALUES (?, 'whatsapp', 'confirmation', ?, ?, 'sent')
      `).run(appointmentId, client.phone, whatsappMessage);

      if (client.email) {
        db.prepare(`
          INSERT INTO notifications (appointment_id, channel, trigger_type, recipient, message, status)
          VALUES (?, 'email', 'confirmation', ?, ?, 'sent')
        `).run(appointmentId, client.email, `Confirmação de Agendamento #${code} - ${service.name}`);
      }

      // Generate Calendar links
      const googleCalendarUrl = buildGoogleCalendarUrl(appointment, service, barber);
      const whatsappUrl = buildWhatsAppUrl(client.phone, whatsappMessage);

      return json({
        success: true,
        message: 'Agendamento confirmado com sucesso!',
        appointment: {
          id: appointment.id,
          code: appointment.code,
          appointmentDate: appointment.appointment_date,
          startTime: appointment.start_time,
          endTime: appointment.end_time,
          totalPrice: appointment.total_price,
          status: appointment.status
        },
        client: {
          name: client.name,
          phone: client.phone,
          email: client.email,
          preferences: client.preferences
        },
        service: {
          name: service.name,
          duration: service.duration_minutes,
          price: service.price
        },
        barber: {
          name: barber.name,
          title: barber.title,
          photo: barber.photo
        },
        integrations: {
          googleCalendarUrl,
          whatsappUrl,
          icsDownloadUrl: `/api/appointments/${appointment.id}/ics`
        }
      }, 201);
    }

    // ----------------------------------------------------
    // API: Lookup Appointments (by Code or Phone)
    // ----------------------------------------------------
    if (pathname === '/api/appointments/lookup' && method === 'GET') {
      const q = (urlObj.searchParams.get('query') || '').trim();
      if (!q) return error('Informe o código do agendamento ou telefone');

      // Remove punctuation for phone lookup
      const cleanQ = q.replace(/\D/g, '');

      const appointments = db.prepare(`
        SELECT a.id, a.code, a.appointment_date, a.start_time, a.end_time, a.status, a.notes, a.total_price,
               c.name as client_name, c.phone as client_phone, c.email as client_email, c.preferences,
               s.name as service_name, s.duration_minutes as service_duration,
               b.id as barber_id, b.name as barber_name, b.photo as barber_photo
        FROM appointments a
        JOIN clients c ON a.client_id = c.id
        JOIN services s ON a.service_id = s.id
        JOIN barbers b ON a.barber_id = b.id
        WHERE UPPER(a.code) = UPPER(?) OR c.phone LIKE ? OR replace(replace(replace(replace(c.phone, '(', ''), ')', ''), '-', ''), ' ', '') LIKE ?
        ORDER BY a.appointment_date DESC, a.start_time DESC
      `).all(q, `%${q}%`, `%${cleanQ}%`);

      return json(appointments);
    }

    // ----------------------------------------------------
    // API: Download .ics Calendar File
    // ----------------------------------------------------
    if (pathname.startsWith('/api/appointments/') && pathname.endsWith('/ics') && method === 'GET') {
      const apptId = pathname.split('/')[3];
      const appt = db.prepare(`
        SELECT a.*, c.name as client_name, c.phone as client_phone, c.email as client_email,
               s.name as service_name, s.price as service_price,
               b.name as barber_name
        FROM appointments a
        JOIN clients c ON a.client_id = c.id
        JOIN services s ON a.service_id = s.id
        JOIN barbers b ON a.barber_id = b.id
        WHERE a.id = ?
      `).get(Number(apptId));

      if (!appt) return error('Agendamento não encontrado', 404);

      const ics = generateIcsContent(
        appt,
        { name: appt.service_name, price: appt.service_price },
        { name: appt.barber_name },
        { name: appt.client_name }
      );

      res.writeHead(200, {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': `attachment; filename="corte-certo-${appt.code}.ics"`
      });
      res.end(ics);
      return;
    }

    // ----------------------------------------------------
    // API: Cancel Appointment
    // ----------------------------------------------------
    if (pathname.startsWith('/api/appointments/') && pathname.endsWith('/cancel') && method === 'POST') {
      const apptId = pathname.split('/')[3];
      const body = await parseJson(req);
      const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(Number(apptId));
      if (!appt) return error('Agendamento não encontrado', 404);

      if (appt.status === 'cancelled') {
        return error('Este agendamento já se encontra cancelado');
      }

      db.prepare(`
        UPDATE appointments
        SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(appt.id);

      // Log notification
      const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(appt.client_id);
      const msg = `❌ Seu agendamento #${appt.code} na Barbearia Corte Certo foi cancelado com sucesso. Esperamos ver você em breve! Motivo: ${body.reason || 'Solicitado pelo cliente'}`;
      db.prepare(`
        INSERT INTO notifications (appointment_id, channel, trigger_type, recipient, message, status)
        VALUES (?, 'whatsapp', 'cancellation', ?, ?, 'sent')
      `).run(appt.id, client.phone, msg);

      return json({ success: true, message: 'Agendamento cancelado com sucesso' });
    }

    // ----------------------------------------------------
    // API: Reschedule Appointment
    // ----------------------------------------------------
    if (pathname.startsWith('/api/appointments/') && pathname.endsWith('/reschedule') && method === 'POST') {
      const apptId = pathname.split('/')[3];
      const body = await parseJson(req);
      const { newDate, newStartTime, newBarberId } = body;

      if (!newDate || !newStartTime) {
        return error('Nova data e horário são obrigatórios');
      }

      const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(Number(apptId));
      if (!appt) return error('Agendamento não encontrado', 404);

      const service = db.prepare('SELECT * FROM services WHERE id = ?').get(appt.service_id);
      const duration = service.duration_minutes;
      const startMins = timeToMinutes(newStartTime);
      const endMins = startMins + duration;
      const newEndTime = minutesToTime(endMins);

      const targetBarberId = newBarberId ? Number(newBarberId) : appt.barber_id;

      // Check collision
      const conflict = db.prepare(`
        SELECT id FROM appointments
        WHERE barber_id = ? AND appointment_date = ? AND id != ? AND status IN ('confirmed', 'rescheduled')
        AND NOT (end_time <= ? OR start_time >= ?)
      `).get(targetBarberId, newDate, appt.id, newStartTime, newEndTime);

      if (conflict) {
        return error('O horário escolhido já está ocupado por outro cliente', 409);
      }

      db.prepare(`
        UPDATE appointments
        SET appointment_date = ?, start_time = ?, end_time = ?, barber_id = ?, status = 'confirmed', updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(newDate, newStartTime, newEndTime, targetBarberId, appt.id);

      const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(appt.client_id);
      const barber = db.prepare('SELECT * FROM barbers WHERE id = ?').get(targetBarberId);

      const formattedDate = newDate.split('-').reverse().join('/');
      const msg = `🔄 Seu agendamento #${appt.code} foi REMARCADO com sucesso para ${formattedDate} às ${newStartTime} com ${barber.name}. Nos vemos lá!`;

      db.prepare(`
        INSERT INTO notifications (appointment_id, channel, trigger_type, recipient, message, status)
        VALUES (?, 'whatsapp', 'reschedule', ?, ?, 'sent')
      `).run(appt.id, client.phone, msg);

      return json({ success: true, message: 'Agendamento remarcado com sucesso!' });
    }

    // ----------------------------------------------------
    // API: Auth (Login)
    // ----------------------------------------------------
    if (pathname === '/api/auth/login' && method === 'POST') {
      const { email, password } = await parseJson(req);
      if (!email || !password) return error('E-mail e senha são obrigatórios');

      const user = db.prepare('SELECT * FROM users WHERE email = ? AND active = 1').get(email.trim());
      if (!user) return error('Credenciais inválidas', 401);

      const valid = verifyPassword(password, user.salt, user.password_hash);
      if (!valid) return error('Credenciais inválidas', 401);

      // Check if user is linked to a barber
      const barber = db.prepare('SELECT id FROM barbers WHERE user_id = ?').get(user.id);

      const token = generateToken();
      const userData = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        barberId: barber ? barber.id : null,
        avatar: user.avatar
      };

      sessions.set(token, {
        user: userData,
        expiresAt: Date.now() + 24 * 60 * 60 * 1000 // 24 hours
      });

      return json({ token, user: userData });
    }

    // ----------------------------------------------------
    // API: Admin / Staff Dashboard Stats
    // ----------------------------------------------------
    if (pathname === '/api/admin/dashboard' && method === 'GET') {
      const user = getAuthUser(req);
      if (!user) return error('Não autorizado', 401);

      const todayStr = new Date().toISOString().split('T')[0];

      let barberFilter = '';
      const params = [];
      if (user.role === 'barber' && user.barberId) {
        barberFilter = ' AND a.barber_id = ?';
        params.push(user.barberId);
      }

      // Today's appointments count
      const todayTotal = db.prepare(`
        SELECT count(*) as count FROM appointments a
        WHERE a.appointment_date = ? ${barberFilter}
      `).get(todayStr, ...params).count;

      const todayConfirmed = db.prepare(`
        SELECT count(*) as count FROM appointments a
        WHERE a.appointment_date = ? AND a.status = 'confirmed' ${barberFilter}
      `).get(todayStr, ...params).count;

      const todayCompleted = db.prepare(`
        SELECT count(*) as count FROM appointments a
        WHERE a.appointment_date = ? AND a.status = 'completed' ${barberFilter}
      `).get(todayStr, ...params).count;

      // Total revenue (completed)
      const revenue = db.prepare(`
        SELECT COALESCE(SUM(a.total_price), 0) as total FROM appointments a
        WHERE a.status = 'completed' ${barberFilter}
      `).get(...params).total;

      // Total clients count
      const clientCount = db.prepare('SELECT count(*) as count FROM clients').get().count;

      // Today's schedule list
      const todayAppointments = db.prepare(`
        SELECT a.id, a.code, a.appointment_date, a.start_time, a.end_time, a.status, a.notes, a.total_price,
               c.name as client_name, c.phone as client_phone, c.preferences,
               s.name as service_name,
               b.name as barber_name
        FROM appointments a
        JOIN clients c ON a.client_id = c.id
        JOIN services s ON a.service_id = s.id
        JOIN barbers b ON a.barber_id = b.id
        WHERE a.appointment_date = ? ${barberFilter}
        ORDER BY a.start_time ASC
      `).all(todayStr, ...params);

      return json({
        todayStr,
        metrics: {
          todayTotal,
          todayConfirmed,
          todayCompleted,
          revenue,
          clientCount
        },
        todayAppointments
      });
    }

    // ----------------------------------------------------
    // API: Admin Appointments List (with filters)
    // ----------------------------------------------------
    if (pathname === '/api/admin/appointments' && method === 'GET') {
      const user = getAuthUser(req);
      if (!user) return error('Não autorizado', 401);

      const date = urlObj.searchParams.get('date');
      const barberId = urlObj.searchParams.get('barberId');
      const status = urlObj.searchParams.get('status');

      let query = `
        SELECT a.id, a.code, a.appointment_date, a.start_time, a.end_time, a.status, a.notes, a.total_price,
               c.id as client_id, c.name as client_name, c.phone as client_phone, c.email as client_email, c.preferences,
               s.id as service_id, s.name as service_name, s.duration_minutes as service_duration,
               b.id as barber_id, b.name as barber_name
        FROM appointments a
        JOIN clients c ON a.client_id = c.id
        JOIN services s ON a.service_id = s.id
        JOIN barbers b ON a.barber_id = b.id
        WHERE 1=1
      `;
      const params = [];

      if (user.role === 'barber' && user.barberId) {
        query += ' AND a.barber_id = ?';
        params.push(user.barberId);
      } else if (barberId) {
        query += ' AND a.barber_id = ?';
        params.push(Number(barberId));
      }

      if (date) {
        query += ' AND a.appointment_date = ?';
        params.push(date);
      }

      if (status) {
        query += ' AND a.status = ?';
        params.push(status);
      }

      query += ' ORDER BY a.appointment_date DESC, a.start_time DESC LIMIT 100';

      const appointments = db.prepare(query).all(...params);
      return json(appointments);
    }

    // ----------------------------------------------------
    // API: Admin Update Appointment Status
    // ----------------------------------------------------
    if (pathname.startsWith('/api/admin/appointments/') && pathname.endsWith('/status') && method === 'POST') {
      const user = getAuthUser(req);
      if (!user) return error('Não autorizado', 401);

      const apptId = pathname.split('/')[4];
      const { status } = await parseJson(req);

      if (!['confirmed', 'completed', 'cancelled'].includes(status)) {
        return error('Status inválido');
      }

      db.prepare(`
        UPDATE appointments
        SET status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(status, Number(apptId));

      return json({ success: true, message: `Status alterado para ${status}` });
    }

    // ----------------------------------------------------
    // API: Admin Clients List
    // ----------------------------------------------------
    if (pathname === '/api/admin/clients' && method === 'GET') {
      const user = getAuthUser(req);
      if (!user) return error('Não autorizado', 401);

      const clients = db.prepare(`
        SELECT c.*,
               COUNT(a.id) as total_appointments,
               MAX(a.appointment_date) as last_visit
        FROM clients c
        LEFT JOIN appointments a ON c.id = a.client_id
        GROUP BY c.id
        ORDER BY c.name ASC
      `).all();

      return json(clients);
    }

    // ----------------------------------------------------
    // API: Admin Notifications List & Manual Trigger
    // ----------------------------------------------------
    if (pathname === '/api/admin/notifications' && method === 'GET') {
      const user = getAuthUser(req);
      if (!user) return error('Não autorizado', 401);

      const notifications = db.prepare(`
        SELECT n.*, a.code as appointment_code
        FROM notifications n
        LEFT JOIN appointments a ON n.appointment_id = a.id
        ORDER BY n.id DESC
        LIMIT 50
      `).all();

      return json(notifications);
    }

    if (pathname === '/api/admin/trigger-reminders' && method === 'POST') {
      const user = getAuthUser(req);
      if (!user) return error('Não autorizado', 401);
      checkAndSendReminders();
      return json({ success: true, message: 'Verificação de lembretes automáticos executada com sucesso!' });
    }

    // ----------------------------------------------------
    // API: Blocked Slots (Vacations, Lunch, Breaks)
    // ----------------------------------------------------
    if (pathname === '/api/admin/blocked-slots' && method === 'GET') {
      const user = getAuthUser(req);
      if (!user) return error('Não autorizado', 401);

      const blocks = db.prepare(`
        SELECT b.*, bar.name as barber_name
        FROM blocked_slots b
        LEFT JOIN barbers bar ON b.barber_id = bar.id
        ORDER BY b.date DESC, b.start_time ASC
      `).all();
      return json(blocks);
    }

    if (pathname === '/api/admin/blocked-slots' && method === 'POST') {
      const user = getAuthUser(req);
      if (!user) return error('Não autorizado', 401);

      const { barberId, date, startTime, endTime, reason } = await parseJson(req);
      if (!date || !startTime || !endTime) return error('Data, hora inicial e hora final são obrigatórias');

      db.prepare(`
        INSERT INTO blocked_slots (barber_id, date, start_time, end_time, reason)
        VALUES (?, ?, ?, ?, ?)
      `).run(barberId ? Number(barberId) : null, date, startTime, endTime, reason || 'Bloqueio de agenda');

      return json({ success: true, message: 'Bloqueio adicionado com sucesso!' }, 201);
    }

    if (pathname.startsWith('/api/admin/blocked-slots/') && method === 'DELETE') {
      const user = getAuthUser(req);
      if (!user) return error('Não autorizado', 401);
      const id = pathname.split('/')[4];
      db.prepare('DELETE FROM blocked_slots WHERE id = ?').run(Number(id));
      return json({ success: true, message: 'Bloqueio removido' });
    }

    // ----------------------------------------------------
    // Static Files Server
    // ----------------------------------------------------
    let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);

    // Security check: prevent directory traversal
    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Access Denied');
      return;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const mimeTypes = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon',
        '.ics': 'text/calendar; charset=utf-8'
      };

      const contentType = mimeTypes[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': contentType });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    // Fallback: 404
    error('Rota não encontrada', 404);

  } catch (err) {
    console.error('Server error:', err);
    error('Erro interno no servidor: ' + err.message, 500);
  }
});

server.listen(PORT, () => {
  console.log(`💈 Barbearia Corte Certo rodando em http://localhost:${PORT}`);
  console.log(`📅 Sistema de agendamentos ativo e SQLite pronto.`);
});
