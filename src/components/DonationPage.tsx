import { ArrowUpRight, Bug, Check, Copy, Globe, MessageCircle, Server, Share2, ShieldCheck, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import BackButton from "./BackButton";
import Footer from "./Footer";
import SectionTitle from "./SectionTitle";

const BMC_URL = "https://www.buymeacoffee.com/myspeak.team";
const SITE_URL = "https://myspeak.team";
const FEEDBACK_URL = "https://t.me/oazizcc";

/*
 * Deliberately quiet: one action, no pop-ups, no animation, no counters and
 * no urgency. Supporting is optional and the page says so. Payment happens on
 * Buy Me a Coffee in a new tab; this page never loads their widget.
 */

/** QR for the same support link, so phone users can scan instead of typing. */
function useSupportQr() {
  const [src, setSrc] = useState("");

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(BMC_URL, {
      width: 360,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0a0a0e", light: "#ffffff" },
    })
      .then((url) => active && setSrc(url))
      .catch(() => active && setSrc(""));
    return () => {
      active = false;
    };
  }, []);

  return src;
}

const USES = [
  {
    icon: Server,
    color: "text-blue-400",
    bg: "bg-blue-500/10",
    title: "Servers and bandwidth",
    text: "The server that runs rooms, presence and chat, plus voice usage.",
  },
  {
    icon: Globe,
    color: "text-violet-400",
    bg: "bg-violet-500/10",
    title: "Domain and hosting renewals",
    text: "Keeping myspeak.team online and reachable.",
  },
  {
    icon: Wrench,
    color: "text-emerald-400",
    bg: "bg-emerald-500/10",
    title: "Fixes and new features",
    text: "Time to keep improving MySpeak instead of just keeping it alive.",
  },
];

export default function DonationPage() {
  const qrSrc = useSupportQr();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copySiteLink() {
    try {
      await navigator.clipboard.writeText(SITE_URL);
      setCopied(true);
    } catch {
      // Clipboard blocked (permissions or insecure context): nothing to undo.
    }
  }

  return (
    <main className="flex min-h-screen flex-col">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 py-8 sm:px-6 sm:py-10">
        <BackButton to="/" className="mb-12" />

        {/* 1. What this is, in two sentences. */}
        <header className="mb-12">
          <p className="mb-3 text-sm font-medium text-zinc-500">Support MySpeak</p>
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-100 sm:text-4xl">
            Help keep MySpeak free
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-zinc-400">
            MySpeak has no ads, no accounts and no tracking. It is paid for by the people who use it.
            If it is useful to you, you can chip in. It is completely optional, and MySpeak stays
            free either way.
          </p>
        </header>

        {/* 2. The one action, plus the same link as a QR code for phones. */}
        <section aria-labelledby="support-heading" className="glass-card mb-14 grid gap-8 p-6 sm:grid-cols-[1fr_auto] sm:items-center sm:p-8">
          <div>
            <h2 id="support-heading" className="text-lg font-semibold text-zinc-100">
              Make a one-time contribution
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              Any amount helps. You choose it on Buy Me a Coffee, and you can leave a short note if
              you like.
            </p>

            <a
              href={BMC_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary mt-6 inline-flex h-11 items-center gap-2 px-5 text-sm"
            >
              Support on Buy Me a Coffee
              <ArrowUpRight size={15} />
            </a>

            <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-zinc-500">
              <ShieldCheck size={14} className="mt-px shrink-0 text-zinc-500" />
              Opens buymeacoffee.com in a new tab. Payment is handled there; MySpeak never sees your
              card details.
            </p>
          </div>

          <div className="hidden flex-col items-center gap-3 sm:flex sm:border-l sm:border-white/[0.06] sm:pl-8">
            <div className="rounded-xl bg-white p-2">
              {qrSrc ? (
                <img
                  src={qrSrc}
                  alt="QR code that opens MySpeak's Buy Me a Coffee page"
                  width={136}
                  height={136}
                  className="block h-[136px] w-[136px]"
                />
              ) : (
                <div className="h-[136px] w-[136px] rounded bg-black/5" />
              )}
            </div>
            <p className="text-xs text-zinc-500">On your phone? Scan it.</p>
          </div>
        </section>

        {/* 3. Transparency: where the money goes. */}
        <section aria-labelledby="uses-heading" className="mb-14">
          <SectionTitle id="uses-heading">Where your support goes</SectionTitle>
          <ul className="grid gap-3 sm:grid-cols-3">
            {USES.map(({ icon: Icon, color, bg, title, text }) => (
              <li key={title} className="glass-card p-5">
                <div className={`mb-4 flex h-11 w-11 items-center justify-center rounded-xl ${bg}`}>
                  <Icon size={22} className={color} />
                </div>
                <h3 className="text-sm font-medium text-zinc-200">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-500">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* 4. A way to help that costs nothing, so nobody leaves feeling pressured. */}
        <section aria-labelledby="free-help-heading" className="mb-16">
          <SectionTitle id="free-help-heading">Other ways to help</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="glass-card flex items-center justify-between gap-4 p-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/10">
                <Share2 size={22} className="text-amber-400" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-medium text-zinc-200">Tell a friend</h3>
                <p className="mt-1 text-sm text-zinc-500">Share the link</p>
              </div>
              <button
                type="button"
                onClick={copySiteLink}
                className="btn-secondary inline-flex h-9 shrink-0 items-center gap-1.5 px-3 text-xs"
                aria-live="polite"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="glass-card flex items-center justify-between gap-4 p-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-500/10">
                <Bug size={22} className="text-rose-400" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-medium text-zinc-200">Send feedback</h3>
                <p className="mt-1 text-sm text-zinc-500">Bugs or ideas</p>
              </div>
              <a
                href={FEEDBACK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex h-9 shrink-0 items-center gap-1.5 px-3 text-xs"
              >
                <MessageCircle size={13} />
                Message
              </a>
            </div>
          </div>
          <p className="mt-8 text-center text-sm text-zinc-500">Thank you for using MySpeak.</p>
        </section>

        <Footer />
      </div>
    </main>
  );
}
