# 💈 Corte Certo - Sistema Completo de Agendamento e Gestão para Barbearias

Sistema web moderno, responsivo e intuitivo para agendamento de clientes e gerenciamento operacional de barbearias, inspirado no modelo **Corte Certo** (`https://corte-certo-75--37eqg7e8.preview.emergentagent.com/`).

---

## 🚀 Como Executar o Projeto

O projeto foi construído utilizando os módulos nativos do **Node.js** (incluindo o banco de dados relacional **`node:sqlite`** nativo do Node 22). Isso significa que **não é necessário instalar nenhuma dependência externa via npm** — ele roda instantaneamente em qualquer máquina com Node.js 22+.

### 1. Acessar a pasta do projeto:
```bash
cd "C:\Users\gilds\.gemini\antigravity\scratch\corte-certo"
```

### 2. Iniciar o servidor:
```bash
node server.js
```
*Ou usando npm:*
```bash
npm start
```

### 3. Acessar no navegador:
Abra seu navegador em: **(http://localhost:3000](https://corte-certo-529930594032.southamerica-east1.run.app/))**

---

## 📌 Requisitos Atendidos

### ✅ Requisitos Funcionais

1. **Cadastro de Clientes & Preferências:**
   - Coleta de Nome, Telefone/WhatsApp (com máscara automática), E-mail, Observações e **Preferências de Corte/Estilo** (ex: *degradê navalhado, tesoura no topo, café sem açúcar*).
   - As preferências ficam salvas na base de dados para atendimentos futuros.

2. **Agenda de Horários Inteligente:**
   - Definição de dias de funcionamento (Terça a Sábado das 09:00 às 19:30, Segunda das 13:00 às 19:00, Domingo fechado).
   - Bloqueio automático de horários já ocupados em tempo real (evita *double-booking*).
   - Intervalos de almoço respeitados e possibilidade de bloqueio de horários manuais (médico, folga, manutenção).

3. **Agendamento de Serviços:**
   - Catálogo com categorias (Cortes, Barba, Combos, Estética, Infantil).
   - Duração estimada e preço de cada serviço.
   - Escolha do barbeiro responsável ou opção **"Qualquer Profissional (Mais Rápido)"**, que distribui automaticamente para o primeiro barbeiro livre.

4. **Confirmação e Notificações:**
   - **WhatsApp:** Botão com link direto (`https://api.whatsapp.com/send?phone=...&text=...`) gerando a mensagem formatada pronta para envio no WhatsApp do cliente com todos os detalhes e emojis.
   - **SMS & E-mail:** Registro e simulação com log completo no painel administrativo.
   - **Lembretes Automáticos:** Motor em background (`setInterval` ativo a cada 2 minutos) que monitora agendamentos das próximas **24 horas** e **2 horas** antes do atendimento e dispara os lembretes para evitar faltas (*no-show*).

5. **Cancelamento e Remarcação:**
   - Aba **"Meus Agendamentos"**: o cliente ou equipe pesquisa por telefone ou pelo código `#CC-XXXX`.
   - **Remarcar:** Abre modal interativo onde o cliente escolhe a nova data e horários livres sem precisar preencher os dados cadastrais novamente.
   - **Cancelar:** Libera imediatamente o horário na agenda e registra o motivo e a notificação.

---

### ⚙️ Requisitos Técnicos

1. **Banco de Dados Relacional Estruturado (SQLite):**
   - Arquivo `corte_certo.db` persistente.
   - Tabelas estruturadas com chaves estrangeiras: `clients`, `users`, `barbers`, `services`, `barber_working_hours`, `blocked_slots`, `appointments`, `notifications`.
   - Índices para busca rápida por data, código e telefone.

2. **Interface do Usuário (UI/UX) Moderna:**
   - Tema *Dark Luxury* com acabamento elegante em tons de grafite, preto fosco e detalhes em dourado/âmbar.
   - Design responsivo (mobile-first, compatível com smartphones, tablets e desktop).
   - Fluxo guiado em 5 passos (*wizard*) com feedback tátil e visual.

3. **Controle de Acesso e Autenticação:**
   - Senhas criptografadas com `scrypt` e salt aleatório.
   - Perfis distintos de acesso:
     - **Administrador (Gerência):** Acesso a métricas de faturamento, todos os barbeiros, cadastro de serviços e bloqueios gerais.
     - **Barbeiro Profissional:** Visualização e gestão dos seus próprios atendimentos do dia.

4. **Integração com Calendários:**
   - **Google Calendar:** Link direto gerado com parâmetros completos do evento (título, descrição, horário de início/fim e endereço).
   - **Outlook / Apple Calendar:** Download direto de arquivo padronizado `.ics` (`iCalendar`) com alarme automático de 2 horas antes configurado.

5. **Escalabilidade & Arquitetura Limpa:**
   - Separação clara entre camada de dados (`database.js`), API REST e rotas (`server.js`) e interface de usuário (`public/`).
   - Sem dependências pesadas, inicialização em milissegundos e baixo consumo de memória.

---

## 🔑 Credenciais para Teste Rápido

Para acessar o **Painel da Equipe** (no canto superior direito do menu):

| Perfil | E-mail | Senha |
|---|---|---|
| **Administrador Geral (Gerente)** | `admin@cortecerto.com` | `admin123` |
| **Barbeiro (Carlos Navalha)** | `carlos@cortecerto.com` | `barbeiro123` |
| **Barbeiro (Lucas Silva)** | `lucas@cortecerto.com` | `barbeiro123` |

*Dica: Na tela de login, há botões de preenchimento automático para testar com um clique.*

### Agendamentos e Clientes Pré-carregados para Teste:
- Código `#CC-1001` (Cliente: Gabriel Oliveira - Tel: `(11) 97123-4567`)
- Código `#CC-1002` (Cliente: Mateus Santos - Tel: `(11) 98234-5678`)
- Código `#CC-1003` (Cliente: Rafael Costa - Tel: `(11) 99345-6789`)

---

## 📂 Estrutura de Arquivos

```
corte-certo/
├── corte_certo.db       # Banco de dados SQLite persistente
├── database.js          # Esquema relacional, índices, hashing e dados de exemplo (seeds)
├── package.json         # Manifesto do projeto e scripts
├── README.md            # Documentação completa
├── server.js            # Servidor HTTP, API REST e motor de lembretes em background
└── public/
    ├── app.js           # Lógica frontend (wizard, busca, remarcação, painel admin)
    ├── index.html       # Estrutura HTML5 moderna e acessível
    └── styles.css       # Design System (Dark Luxury, responsivo, animações)
```
