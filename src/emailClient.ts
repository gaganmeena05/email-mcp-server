import imapSimple from 'imap-simple';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';

export interface Email {
  id: string;
  sender: string;
  subject: string;
  date: string;
  body: string;
}

// Function to get the IMAP config dynamically from env variables
function getImapConfig() {
  const user = process.env.EMAIL_ADDRESS;
  const password = process.env.APP_PASSWORD;

  if (!user || !password) {
    throw new Error("Missing EMAIL_ADDRESS or APP_PASSWORD in .env file");
  }

  return {
    imap: {
      user,
      password,
      host: 'imap.gmail.com', // Default to Gmail
      port: 993,
      tls: true,
      authTimeout: 10000,
      tlsOptions: { rejectUnauthorized: false }
    }
  };
}

// Helper to map IMAP messages to our Email interface
function mapImapMessagesToEmails(messages: any[]): Omit<Email, 'body'>[] {
  return messages.map((msg) => {
    const headerPart = msg.parts.find((part: any) => part.which === 'HEADER');
    const subject = headerPart?.body?.subject?.[0] || 'No Subject';
    const sender = headerPart?.body?.from?.[0] || 'Unknown Sender';
    
    return {
      id: msg.attributes.uid.toString(),
      sender,
      subject,
      date: msg.attributes.date.toISOString(),
    };
  });
}

export async function getRecentEmails(limit: number = 10): Promise<Omit<Email, 'body'>[]> {
  console.error("Starting getRecentEmails...");
  const connection = await imapSimple.connect(getImapConfig());
  const box = await connection.openBox('INBOX');
  const totalMessages = (box as any).messages.total;
  
  const start = Math.max(1, totalMessages - limit + 1);
  const searchCriteria = [`${start}:*`]; 

  const fetchOptions = { bodies: ['HEADER'], struct: true };
  const messages = await connection.search(searchCriteria, fetchOptions);
  
  const recentMessages = messages.slice(-limit).reverse(); 
  const emails = mapImapMessagesToEmails(recentMessages);

  connection.end();
  return emails;
}

export async function getEmailContent(id: string): Promise<string> {
  const connection = await imapSimple.connect(getImapConfig());
  await connection.openBox('INBOX');

  const searchCriteria = [['UID', id]];
  const fetchOptions = { bodies: [''], struct: true };

  const messages = await connection.search(searchCriteria, fetchOptions);
  
  if (messages.length === 0) {
    connection.end();
    throw new Error(`Email with id ${id} not found.`);
  }

  const allPart = messages[0].parts.find((part: any) => part.which === '');
  if (!allPart || !allPart.body) {
    connection.end();
    throw new Error(`Could not read body for email ${id}.`);
  }

  const parsed = await simpleParser(allPart.body);
  connection.end();
  return parsed.text || "No text body available.";
}

// --- NEW FEATURES ---

export async function searchEmails(query: string, limit: number = 10): Promise<Omit<Email, 'body'>[]> {
  console.error(`Starting searchEmails with query: ${query}...`);
  const connection = await imapSimple.connect(getImapConfig());
  await connection.openBox('INBOX');

  // Search by either sender or subject
  const searchCriteria = [['OR', ['FROM', query], ['SUBJECT', query]]];
  const fetchOptions = { bodies: ['HEADER'], struct: true };
  
  const messages = await connection.search(searchCriteria, fetchOptions);
  const recentMessages = messages.slice(-limit).reverse();
  const emails = mapImapMessagesToEmails(recentMessages);
  
  connection.end();
  return emails;
}

export async function getUnreadEmails(limit: number = 10): Promise<Omit<Email, 'body'>[]> {
  console.error("Starting getUnreadEmails...");
  const connection = await imapSimple.connect(getImapConfig());
  await connection.openBox('INBOX');

  const searchCriteria = ['UNSEEN'];
  const fetchOptions = { bodies: ['HEADER'], struct: true };
  
  const messages = await connection.search(searchCriteria, fetchOptions);
  const recentMessages = messages.slice(-limit).reverse();
  const emails = mapImapMessagesToEmails(recentMessages);
  
  connection.end();
  return emails;
}

export async function markAsRead(id: string): Promise<boolean> {
  console.error(`Starting markAsRead for email ID: ${id}...`);
  const connection = await imapSimple.connect(getImapConfig());
  await connection.openBox('INBOX');

  // imap-simple expects the id as a number
  await connection.addFlags(parseInt(id, 10), '\\Seen');
  
  connection.end();
  return true;
}

export async function summarizeEmailInternally(id: string): Promise<string> {
  const content = await getEmailContent(id);
  return `[Mock Internal Summary] This email is ${content.length} characters long.`;
}

// --- SMTP / SENDING FEATURES ---

function getSmtpTransporter() {
  const user = process.env.EMAIL_ADDRESS;
  const pass = process.env.APP_PASSWORD;
  
  if (!user || !pass) {
    throw new Error("Missing EMAIL_ADDRESS or APP_PASSWORD in .env file");
  }

  return nodemailer.createTransport({
    service: 'gmail', // Default to gmail for simplicity
    auth: {
      user,
      pass
    }
  });
}

export async function sendEmail(to: string, subject: string, body: string): Promise<string> {
  console.error(`Sending email to ${to}...`);
  const transporter = getSmtpTransporter();
  
  const info = await transporter.sendMail({
    from: process.env.EMAIL_ADDRESS,
    to,
    subject,
    text: body
  });
  
  return `Message sent: ${info.messageId}`;
}

export async function replyToEmail(originalEmailId: string, body: string): Promise<string> {
  console.error(`Replying to email ID ${originalEmailId}...`);
  
  // 1. Fetch the original email to get its Message-ID, Subject, and Sender
  const connection = await imapSimple.connect(getImapConfig());
  await connection.openBox('INBOX');

  const searchCriteria = [['UID', originalEmailId]];
  const fetchOptions = { bodies: ['HEADER'], struct: true };

  const messages = await connection.search(searchCriteria, fetchOptions);
  
  if (messages.length === 0) {
    connection.end();
    throw new Error(`Original email with id ${originalEmailId} not found.`);
  }

  const msg = messages[0];
  const headerPart = msg.parts.find((part: any) => part.which === 'HEADER');
  
  if (!headerPart || !headerPart.body) {
    connection.end();
    throw new Error(`Could not read headers for email ${originalEmailId}.`);
  }

  const originalSender = headerPart.body.from?.[0] || '';
  const originalSubject = headerPart.body.subject?.[0] || '';
  const originalMessageId = headerPart.body['message-id']?.[0] || '';

  connection.end();

  if (!originalSender) throw new Error("Could not determine original sender to reply to.");

  // 2. Format the reply subject
  const replySubject = originalSubject.toLowerCase().startsWith('re:') 
    ? originalSubject 
    : `Re: ${originalSubject}`;

  // 3. Send the reply using SMTP with In-Reply-To and References headers
  const transporter = getSmtpTransporter();
  const info = await transporter.sendMail({
    from: process.env.EMAIL_ADDRESS,
    to: originalSender,
    subject: replySubject,
    text: body,
    inReplyTo: originalMessageId,
    references: originalMessageId // This is what threads it correctly in Gmail!
  });

  return `Reply sent: ${info.messageId}`;
}
