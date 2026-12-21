const URL_REGEX = /(https?:\/\/[^\s]+)/g;

/** Chat text with http(s) links turned into anchors. */
export default function MessageText({ text, onBlue }: { text: string; onBlue: boolean }) {
  const parts = text.split(URL_REGEX);
  return (
    <>
      {parts.map((part, i) => {
        if (part.match(URL_REGEX)) {
          return (
            <a
              key={i}
              href={part}
              target="_blank"
              rel="noopener noreferrer"
              className={`chat-link [overflow-wrap:anywhere] ${
                onBlue
                  ? "text-white decoration-white/55 hover:decoration-white"
                  : "text-[#0A84FF] decoration-[#0A84FF]/50 hover:decoration-[#0A84FF]"
              }`}
            >
              {part}
            </a>
          );
        }
        return part;
      })}
    </>
  );
}
