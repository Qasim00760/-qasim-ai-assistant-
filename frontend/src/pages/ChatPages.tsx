import { Code2, ImageIcon, Languages, MessageSquare } from "lucide-react";
import { useParams } from "react-router-dom";
import { ChatWorkspace } from "../components/ChatWorkspace";
import { CopyCommand } from "../components/ui";
import { useApp } from "../context/AppContext";

export function GeneralPage() {
  const { id } = useParams();
  return (
    <ChatWorkspace
      mode="general"
      conversationId={id}
      title="General Assistant"
      subtitle="Ask anything in English or Roman Urdu. You can attach a document to ask about it."
      icon={MessageSquare}
      allowDocuments
      allowImages
      suggestions={[
        { title: "Explain a concept", prompt: "Explain how a REST API works, in simple words with an example." },
        { title: "Write a professional email", prompt: "Write a short professional email to a client saying the project will be delivered on Friday." },
        { title: "Roman Urdu mein samjhao", prompt: "Machine learning aur deep learning mein kya farq hai? Roman Urdu mein samjhao." },
        { title: "Summarize text", prompt: "Summarize the following text in 5 bullet points:\n\n", prefill: true },
      ]}
    />
  );
}

export function CodingPage() {
  const { id } = useParams();
  const { models, cloud } = useApp();
  const coding = models?.assignments?.coding;
  const missing = models?.connected && coding && !coding.installed;
  return (
    <ChatWorkspace
      mode="coding"
      conversationId={id}
      title="Coding Assistant"
      subtitle="Generate, explain and debug Python, JavaScript, TypeScript, React, SQL, FastAPI and Node.js code. Code is never run automatically."
      icon={Code2}
      allowDocuments
      placeholder="Paste code or describe what you want to build"
      suggestions={[
        { title: "FastAPI CRUD endpoint", prompt: "Write a FastAPI app with SQLite and SQLAlchemy that has CRUD endpoints for a Task model." },
        { title: "Explain code line by line", prompt: "Explain this code line by line:\n\n", prefill: true },
        { title: "Debug an error", prompt: "I get this error, explain the cause and fix it:\n\n", prefill: true },
        { title: "React component", prompt: "Create a React + TypeScript + Tailwind component for a searchable list of users." },
      ]}
      welcomeExtra={
        missing && !cloud ? (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            The coding model <b>{coding?.model}</b> is not installed. Install it with <CopyCommand command={`ollama pull ${coding?.model}`} />, or choose the general model from the model menu above to continue without it.
          </div>
        ) : null
      }
    />
  );
}

const ENGLISH_ACTIONS: { label: string; kind: "send" | "prefill"; text: string }[] = [
  { label: "Correct my grammar", kind: "prefill", text: "Correct my grammar and explain each mistake: " },
  { label: "Roman Urdu to English", kind: "prefill", text: "Translate to English: " },
  { label: "English to Roman Urdu", kind: "prefill", text: "Translate to Roman Urdu: " },
  { label: "Explain a sentence", kind: "prefill", text: "Explain this English sentence in simple words: " },
  { label: "Daily practice", kind: "send", text: "Give me today's 5 English practice exercises at beginner to intermediate level." },
  { label: "Vocabulary", kind: "send", text: "Teach me 5 useful English words for professional work, with Roman Urdu meanings and example sentences." },
  { label: "Role-play: job interview", kind: "send", text: "Let's role-play a job interview for a junior AI developer role. You are the interviewer. Ask me the first question." },
  { label: "Role-play: client call", kind: "send", text: "Let's role-play a call with a freelance client who wants a website. You are the client. Start the conversation." },
];

export function EnglishPage() {
  const { id } = useParams();
  return (
    <ChatWorkspace
      mode="english"
      conversationId={id}
      title="English Learning"
      subtitle="Practice conversation, fix grammar, translate between Roman Urdu and English, and learn new words."
      icon={Languages}
      placeholder="Write in English or Roman Urdu"
      suggestions={[]}
      toolbar={({ send, prefill, streaming }) => (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {ENGLISH_ACTIONS.map((a) => (
            <button
              key={a.label}
              type="button"
              disabled={streaming}
              onClick={() => (a.kind === "send" ? void send(a.text) : prefill(a.text))}
              className="shrink-0 rounded-full border border-zinc-200 px-3 py-1 text-xs text-zinc-600 transition hover:border-zinc-300 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    />
  );
}

export function ImagePage() {
  const { id } = useParams();
  const { models, cloud } = useApp();
  const vision = models?.assignments?.vision;
  const ready = !!vision?.installed;
  return (
    <ChatWorkspace
      mode="image"
      conversationId={id}
      title="Image Assistant"
      subtitle="Upload a photo, screenshot, chart or diagram and ask questions about it."
      icon={ImageIcon}
      allowImages
      placeholder={ready ? "Attach an image and ask a question" : "Install a vision model to use the Image Assistant"}
      blockedReason={models && !ready ? "Image analysis is turned off until a vision model is installed." : null}
      suggestions={
        ready
          ? [
              { title: "Describe a photo", prompt: "Describe this image in detail." },
              { title: "Explain a screenshot", prompt: "Read this screenshot and explain what it shows." },
              { title: "Read a chart", prompt: "Explain this chart: what are the axes and the main trend?" },
              { title: "Explain a diagram", prompt: "Explain this diagram step by step." },
            ].map((s) => ({ ...s, prompt: s.prompt }))
          : []
      }
      welcomeExtra={
        !models ? null : ready ? (
          <p className="mb-6 text-[13px] text-zinc-500">
            Vision model: <b className="font-medium text-zinc-700 dark:text-zinc-300">{vision?.model}</b>. Attach an image with the image button below, then ask your question.
          </p>
        ) : cloud ? (
          <p className="mb-6 text-[13px] text-zinc-500">No image-reading model is available on Groq right now. Choose a vision model in Settings.</p>
        ) : (
          <div className="mb-6 rounded-xl border border-zinc-200 p-5 text-[13px] dark:border-zinc-800">
            <p className="font-medium">No vision model is installed yet</p>
            <p className="mt-1 text-zinc-500 dark:text-zinc-400">Text models like qwen2.5:3b cannot see images, so this assistant needs a separate vision model. Pick one and run the command in PowerShell:</p>
            <ul className="mt-3 space-y-2">
              <li>
                <CopyCommand command="ollama pull moondream" /> <span className="text-zinc-500">about 1.7 GB, fastest on your laptop</span>
              </li>
              <li>
                <CopyCommand command="ollama pull qwen2.5vl:3b" /> <span className="text-zinc-500">about 3.2 GB, reads text in screenshots better, slower</span>
              </li>
            </ul>
            <p className="mt-3 text-zinc-500 dark:text-zinc-400">You can also download it from Settings. After installing, press Refresh models in Settings.</p>
          </div>
        )
      }
    />
  );
}
