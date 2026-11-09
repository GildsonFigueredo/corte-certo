const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');

const DB_PATH = path.join(__dirname, 'corte_certo.db');
const db = new DatabaseSync(DB_PATH);

// Helper for password hashing
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, storedHash) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return hash === storedHash;
}

// Initialize tables
function initDb() {
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      email TEXT,
      preferences TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'barber')),
      phone TEXT,
      avatar TEXT,
      bio TEXT,
      active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS barbers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      name TEXT NOT NULL,
      title TEXT NOT NULL,
      photo TEXT,
      rating REAL DEFAULT 5.0,
      bio TEXT,
      active INTEGER DEFAULT 1,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      price REAL NOT NULL,
      category TEXT DEFAULT 'Cortes',
      icon TEXT DEFAULT 'scissors',
      active INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS barber_working_hours (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barber_id INTEGER NOT NULL,
      day_of_week INTEGER NOT NULL, -- 0=Sunday, 1=Monday ... 6=Saturday
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      break_start TEXT,
      break_end TEXT,
      is_working INTEGER DEFAULT 1,
      FOREIGN KEY (barber_id) REFERENCES barbers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS blocked_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barber_id INTEGER,
      date TEXT NOT NULL, -- YYYY-MM-DD
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (barber_id) REFERENCES barbers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      client_id INTEGER NOT NULL,
      barber_id INTEGER NOT NULL,
      service_id INTEGER NOT NULL,
      appointment_date TEXT NOT NULL, -- YYYY-MM-DD
      start_time TEXT NOT NULL,       -- HH:MM
      end_time TEXT NOT NULL,         -- HH:MM
      status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed', 'completed', 'cancelled', 'rescheduled')),
      notes TEXT,
      total_price REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
      FOREIGN KEY (barber_id) REFERENCES barbers(id) ON DELETE RESTRICT,
      FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER,
      channel TEXT NOT NULL,       -- 'whatsapp', 'email', 'sms'
      trigger_type TEXT NOT NULL,  -- 'confirmation', 'reminder_24h', 'reminder_2h', 'cancellation', 'reschedule'
      recipient TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT DEFAULT 'sent',  -- 'sent', 'pending', 'simulated'
      sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(appointment_date, status);
    CREATE INDEX IF NOT EXISTS idx_appointments_barber ON appointments(barber_id, appointment_date);
    CREATE INDEX IF NOT EXISTS idx_clients_phone ON clients(phone);
    CREATE INDEX IF NOT EXISTS idx_appointments_code ON appointments(code);
  `);

  seedData();
}

function seedData() {
  // Check if users already seeded
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  if (userCount > 0) return;

  console.log('🌱 Seeding initial barbershop data...');

  // 1. Create Admin & Barbers users
  const adminCreds = hashPassword('admin123');
  const barber1Creds = hashPassword('barbeiro123');
  const barber2Creds = hashPassword('barbeiro123');
  const barber3Creds = hashPassword('barbeiro123');

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, salt, role, phone, avatar, bio)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run('Gerência Corte Certo', 'admin@cortecerto.com', adminCreds.hash, adminCreds.salt, 'admin', '(11) 98888-0001', 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80', 'Administrador geral da barbearia');
  const u1 = insertUser.run('Carlos "Navalha" Mendes', 'carlos@cortecerto.com', barber1Creds.hash, barber1Creds.salt, 'barber', '(11) 98888-0002', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80', 'Especialista em Degradê, Fade clássico e navalhado. 8 anos de experiência.');
  const u2 = insertUser.run('Lucas Silva', 'lucas@cortecerto.com', barber2Creds.hash, barber2Creds.salt, 'barber', '(11) 98888-0003', 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=200&q=80', 'Mestre em Barboterapia com toalha quente e alinhamento de barba.');
  const u3 = insertUser.run('Rodrigo Alcantara', 'rodrigo@cortecerto.com', barber3Creds.hash, barber3Creds.salt, 'barber', '(11) 98888-0004', 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=200&q=80', 'Visagista capilar e especialista em cortes clássicos e modernos.');

  // 2. Insert Barbers
  const insertBarber = db.prepare(`
    INSERT INTO barbers (user_id, name, title, photo, rating, bio)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const b1 = insertBarber.run(Number(u1.lastInsertRowid), 'Carlos "Navalha" Mendes', 'Master Barber & Fade Specialist', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80', 4.9, 'Especialista em degrade navalhado, cortes modernos e freestyle.');
  const b2 = insertBarber.run(Number(u2.lastInsertRowid), 'Lucas Silva', 'Especialista em Barboterapia', 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=200&q=80', 4.95, 'Tratamento com toalha quente, alinhamento milimétrico e hidratação.');
  const b3 = insertBarber.run(Number(u3.lastInsertRowid), 'Rodrigo Alcantara', 'Visagista & Estilo Clássico', 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=200&q=80', 4.88, 'Cortes sociais executivos, pompadour, scissor cut e visagismo.');

  // 3. Working Hours (Tuesday to Saturday: 09:00 - 19:30, Monday: 13:00 - 19:00, Sunday: Closed)
  const insertHours = db.prepare(`
    INSERT INTO barber_working_hours (barber_id, day_of_week, start_time, end_time, break_start, break_end, is_working)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const barberIds = [b1.lastInsertRowid, b2.lastInsertRowid, b3.lastInsertRowid];
  for (const bid of barberIds) {
    // 0 = Sunday (Closed)
    insertHours.run(bid, 0, '09:00', '14:00', null, null, 0);
    // 1 = Monday
    insertHours.run(bid, 1, '13:00', '19:00', null, null, 1);
    // 2-6 = Tuesday to Saturday (09:00 - 19:30, break 12:30 - 13:30)
    for (let day = 2; day <= 6; day++) {
      insertHours.run(bid, day, '09:00', '19:30', '12:30', '13:30', 1);
    }
  }

  // 4. Services
  const insertService = db.prepare(`
    INSERT INTO services (name, description, duration_minutes, price, category, icon)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  insertService.run('Corte Masculino Premium', 'Corte com visagismo, tesoura e máquina, finalização com pomada modeladora e lavagem.', 35, 45.00, 'Cabelo', 'scissors');
  insertService.run('Corte Feminino Premium', 'Corte com tesoura com lavagem, hidratação e secado no secador.', 60, 100.00, 'Cabelo', 'scissors');
  insertService.run('Barboterapia & Alinhamento', 'Alinhamento completo, toalha quente aromatizada, massagem facial e hidratação com óleo nobre.', 30, 40.00, 'Barba', 'sparkles');
  insertService.run('Combo Tradicional (Corte + Barba)', 'A combinação perfeita: corte completo com acabamento impecável e barboterapia relaxante.', 60, 75.00, 'Combos', 'flame');
  insertService.run('Degradê Navalhado (Skin Fade)', 'Acabamento ultra raspado na navalha com transição perfeita e esfoliação.', 45, 55.00, 'Cabelo', 'zap');
  insertService.run('Pigmentação de Barba ou Cabelo', 'Correção de falhas e realce da densidade dos fios com acabamento natural duradouro.', 30, 35.00, 'Estética', 'brush');
  insertService.run('Corte Infantil (Até 12 anos)', 'Atendimento com calma, paciência e estilo para a garotada se sentir à vontade.', 30, 40.00, 'Cabelo', 'smile');
  insertService.run('Design de Sobrancelha na Navalha', 'Alinhamento preciso e harmonização com o formato do rosto masculino.', 15, 20.00, 'Estética', 'eye');

  // 5. Sample Clients
  const insertClient = db.prepare(`
    INSERT INTO clients (name, phone, email, preferences, notes)
    VALUES (?, ?, ?, ?, ?)
  `);

  const c1 = insertClient.run('Gabriel Oliveira', '(11) 97123-4567', 'gabriel.oliver@gmail.com', 'Prefere corte com tesoura no topo e fade médio na lateral. Café sem açúcar.', 'Cliente pontual');
  const c2 = insertClient.run('Mateus Santos', '(11) 98234-5678', 'mateus.santos@outlook.com', 'Barba desenhada com toalha quente, pele sensível na região do pescoço.', 'Gosta de assistir aos jogos na TV');
  const c3 = insertClient.run('Rafael Costa', '(11) 99345-6789', 'rafael.costa@empresa.com.br', 'Combo cabelo + barba todo mês. Estilo executivo tradicional.', 'Cliente VIP');

  // 6. Sample Initial Appointments (today and upcoming)
  const todayStr = new Date().toISOString().split('T')[0];
  const insertAppointment = db.prepare(`
    INSERT INTO appointments (code, client_id, barber_id, service_id, appointment_date, start_time, end_time, status, notes, total_price)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertAppointment.run('CC-1001', c1.lastInsertRowid, b1.lastInsertRowid, 1, todayStr, '10:00', '10:35', 'confirmed', 'Primeira vez com Carlos', 45.00);
  insertAppointment.run('CC-1002', c2.lastInsertRowid, b2.lastInsertRowid, 2, todayStr, '14:00', '14:30', 'confirmed', 'Toalha quente com hortelã', 40.00);
  insertAppointment.run('CC-1003', c3.lastInsertRowid, b3.lastInsertRowid, 3, todayStr, '16:00', '17:00', 'confirmed', 'Atendimento executivo', 75.00);

  // 7. Sample Initial Notifications
  const insertNotif = db.prepare(`
    INSERT INTO notifications (appointment_id, channel, trigger_type, recipient, message, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  insertNotif.run(1, 'whatsapp', 'confirmation', '(11) 97123-4567', '✂️ Olá Gabriel! Seu agendamento na Barbearia Corte Certo está CONFIRMADO para hoje às 10:00 com Carlos Mendes.', 'sent');
  insertNotif.run(2, 'whatsapp', 'confirmation', '(11) 98234-5678', '✂️ Olá Mateus! Seu agendamento de Barboterapia está CONFIRMADO para hoje às 14:00 com Lucas Silva.', 'sent');

  console.log('✅ Seeding completed successfully!');
}

module.exports = {
  db,
  initDb,
  hashPassword,
  verifyPassword
};
