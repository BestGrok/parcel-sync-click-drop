export interface Notifier {
  send(to: string, subject: string, text: string): Promise<void>;
}

export const consoleNotifier: Notifier = {
  async send(to, subject) {
    console.log("[alert] (email not configured) to=" + to + " subject=" + subject);
  },
};

/**
 * Resend (https://resend.com) transactional email. Free tier, needs an account + verified domain,
 * so it is only enabled when RESEND_API_KEY and ALERT_FROM are set. Otherwise alerts are in-app only.
 */
export function resendNotifier(apiKey: string, from: string, fetchImpl: typeof fetch = fetch): Notifier {
  return {
    async send(to, subject, text) {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [to], subject, text }),
      });
      if (!res.ok) throw new Error("Resend failed: " + res.status);
    },
  };
}

export function notifierFromEnv(env: Record<string, string | undefined> = process.env): Notifier {
  return env.RESEND_API_KEY && env.ALERT_FROM ? resendNotifier(env.RESEND_API_KEY, env.ALERT_FROM) : consoleNotifier;
}
