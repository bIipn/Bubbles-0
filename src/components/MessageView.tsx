"use client";

import { createContext, memo, useContext, useState } from "react";
import type { ReactNode } from "react";
import Markdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Message, Part, PicturePart, ToolPart } from "@/shared/types";
import { PROVIDER_NAME } from "@/shared/types";
import { asRequest } from "@/shared/words";
import { safeHref } from "./a11y";
import { copyText } from "./client";
import { Book, Dot, File, Globe, Link, Screen, Terminal } from "./icons";

function CodeBlock({ language, text }: { language: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="codeblock">
      {/* A row above the code, not the top of a page. */}
      <header role="none">
        <span>{language}</span>
        <button
          className="plain push"
          onClick={async () => {
            setCopied(await copyText(text));
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </header>
      <pre>
        <code>{text}</code>
      </pre>
    </div>
  );
}

const COMPONENTS: Components = {
  pre({ node }) {
    const code = node?.children[0];
    if (code?.type !== "element") return null;
    const text = code.children.map((c) => (c.type === "text" ? c.value : "")).join("");
    const name = (code.properties.className as string[] | undefined)?.find((c) => c.startsWith("language-"));
    return <CodeBlock language={name?.slice(9) ?? ""} text={text.replace(/\n$/, "")} />;
  },
  a: ({ href, children }) => {
    const safe = safeHref(typeof href === "string" ? href : undefined);
    if (!safe) return <span>{children}</span>;
    // A screen reader is told that it opens in a new tab by words that are on the page once (in App.tsx).
    // Words put inside every link would be copied along with an answer: "the docs (opens in a new tab)".
    return (
      <a href={safe} target="_blank" rel="noopener noreferrer" aria-describedby="opens-in-new-tab">
        {children}
      </a>
    );
  },
  // A picture on another site loads by itself, and its address could carry off
  // something private. Show where it is and let the person decide.
  img: ({ src, alt }) => {
    const safe = safeHref(typeof src === "string" ? src : undefined);
    const label = alt || "Picture";
    if (!safe) return <span>{label}</span>;
    return (
      <a href={safe} target="_blank" rel="noopener noreferrer">
        {label} (opens in a new tab)
      </a>
    );
  },
};

const Prose = memo(function Prose({ text }: { text: string }) {
  return (
    <div className="prose">
      <Markdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
        {text}
      </Markdown>
    </div>
  );
});

const ICON: Record<ToolPart["source"], () => ReactNode> = {
  files: File,
  command: Terminal,
  browser: Globe,
  computer: Screen,
  memory: Book,
  connection: Link,
  other: Dot,
};

/** Puts a + line in one colour and a - line in another. */
function Detail({ text }: { text: string }) {
  const isDiff = /^[+-] /m.test(text) || /^@@ /m.test(text);
  if (!isDiff) return <pre>{text}</pre>;
  return (
    <pre>
      {text.split("\n").map((line, i) => (
        <span key={i} className={line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : undefined}>
          {line}
          {"\n"}
        </span>
      ))}
    </pre>
  );
}

function Tool({ part }: { part: ToolPart }) {
  const Picture = ICON[part.source];
  if (part.source === "memory" && part.status === "done" && part.detail && !part.title.startsWith("Forgot")) {
    const fact = part.title.startsWith("Updated") ? part.detail.split("\nis now\n").at(-1) : part.detail;
    return (
      <p className="saved">
        <Picture />
        <span>
          <b>{part.title}</b>
          <br />
          {fact}
        </span>
      </p>
    );
  }
  const refused = /set to read only/i.test(part.output ?? "") ? "Blocked by Read only" : "You said no";
  const word = part.status === "denied" ? refused : part.status === "failed" ? "Didn't work" : "";
  return (
    <details className="tool">
      <summary>
        <Picture />
        <span>{part.status === "done" ? part.title : asRequest(part.title)}</span>
        {word && <em>{word}</em>}
      </summary>
      {part.detail && <Detail text={part.detail} />}
      {part.output && part.output !== part.detail && <pre>{part.output}</pre>}
      {!part.detail && !part.output && <pre>{part.status === "running" ? "Still going." : "Nothing came back."}</pre>}
    </details>
  );
}

/** The chat an answer is in, so a picture in it knows where to find its file. */
export const ChatId = createContext("");

function Picture({ part }: { part: PicturePart }) {
  const chat = useContext(ChatId);
  if (!chat) return null;
  return (
    <figure className="picture">
      <img src={`/api/threads/${chat}/pictures/${encodeURIComponent(part.file)}`} alt={part.about || "A picture the model made"} loading="lazy" />
      <figcaption>Kept in this project&apos;s pictures as {part.file}</figcaption>
    </figure>
  );
}

function PartView({ part, latest }: { part: Part; latest: boolean }) {
  switch (part.type) {
    case "text":
      return part.text.trim() ? <Prose text={part.text} /> : null;
    case "thinking":
      return (
        <details className="thinking">
          <summary>{latest ? "Thinking" : "Show thinking"}</summary>
          <div>{part.text.trim()}</div>
        </details>
      );
    case "tool":
      return <Tool part={part} />;
    case "note":
      return <p className="note">{part.text}</p>;
    case "picture":
      return <Picture part={part} />;
  }
}

export function Reply({ message, onStop, children }: { message: Message; onStop?: () => void; children?: ReactNode }) {
  const live = message.status === "running";
  return (
    <div className={`turn ${live ? "live" : ""}`} data-model={message.provider}>
      <p className="who">
        {PROVIDER_NAME[message.provider!]} {message.modelName && <small>{message.modelName}</small>}
        {live && onStop && (
          <button className="plain push" aria-label={`Stop ${PROVIDER_NAME[message.provider!]}`} onClick={onStop}>
            Stop
          </button>
        )}
      </p>
      {live && message.parts.length === 0 && <p className="note">On the line</p>}
      {message.parts.map((part, i) => (
        <PartView key={i} part={part} latest={live && i === message.parts.length - 1} />
      ))}
      {message.status === "stopped" && <p className="note">You stopped this answer.</p>}
      {children}
    </div>
  );
}

