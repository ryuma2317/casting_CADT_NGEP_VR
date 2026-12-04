import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { RequestHandler } from 'express';
import { CONFIG } from './config';

const cookieName = 'cadt_operator_session';
const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

export class OperatorAccess {
  private readonly local = loopbackHost.test(CONFIG.HOST === '::1' ? '[::1]' : CONFIG.HOST);
  private readonly credentials: Buffer | undefined;
  private readonly session: string | undefined;
  private readonly sessionDigest: Buffer | undefined;

  constructor() {
    const password = process.env.OPERATOR_PASSWORD;
    if (!this.local && !password) throw new Error('Set OPERATOR_PASSWORD before binding the operator server to a non-loopback HOST.');
    if (password) {
      this.credentials = digest(`operator:${password}`);
      this.session = randomBytes(32).toString('base64url');
      this.sessionDigest = digest(this.session);
    }
  }

  public check(req: IncomingMessage): 200 | 401 | 403 {
    const { host, origin } = req.headers;
    if (!host || (this.local && !this.credentials && !loopbackHost.test(host))) return 403;
    if (origin) {
      try {
        const url = new URL(origin);
        if (!['http:', 'https:'].includes(url.protocol) || url.host !== host.toLowerCase()) return 403;
      } catch {
        return 403;
      }
    }
    if (!this.credentials || this.hasSession(req)) return 200;
    const token = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(req.headers.authorization ?? '')?.[1];
    if (token && timingSafeEqual(this.credentials, digest(Buffer.from(token, 'base64').toString('utf8')))) return 200;
    return 401;
  }

  private hasSession(req: IncomingMessage): boolean {
    const cookie = req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(`${cookieName}=`));
    return !!(this.sessionDigest && cookie &&
      timingSafeEqual(this.sessionDigest, digest(cookie.slice(cookieName.length + 1))));
  }

  public middleware: RequestHandler = (req, res, next) => {
    const status = this.check(req);
    if (status === 401) res.setHeader('WWW-Authenticate', 'Basic realm="CADT VR Operator", charset="UTF-8"');
    if (status !== 200) {
      res.sendStatus(status);
      return;
    }
    if (this.session && !this.hasSession(req)) {
      res.cookie(cookieName, this.session, { httpOnly: true, sameSite: 'strict', secure: !this.local || req.secure });
    }
    if (this.credentials) res.setHeader('Cache-Control', 'private, no-store');
    next();
  };
}
