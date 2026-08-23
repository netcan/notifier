import nodemailer from "nodemailer";

export interface EmailClientOptions {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
  to: string;
}

export interface EmailMessage {
  subject: string;
  text: string;
  html?: string;
}

export interface EmailTransport {
  sendMail(message: EmailMessage & { from: string; to: string }): Promise<unknown>;
}

export interface EmailTransportOptions {
  host: string;
  port: number;
  secure: boolean;
  auth: { user: string; pass: string };
}

export type EmailTransportFactory = (options: EmailTransportOptions) => EmailTransport;

const createTransport: EmailTransportFactory = (options) => nodemailer.createTransport(options);

export class EmailClient {
  private readonly transport: EmailTransport;

  constructor(
    private readonly options: EmailClientOptions,
    transportFactory: EmailTransportFactory = createTransport,
  ) {
    this.transport = transportFactory({
      host: options.host,
      port: options.port,
      secure: options.secure,
      auth: { user: options.user, pass: options.password },
    });
  }

  async send(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.options.from,
      to: this.options.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  }
}
