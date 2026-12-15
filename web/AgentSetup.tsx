import type { ReactNode } from 'react';
import { ChevronDown, Laptop, Server, ShieldCheck, type LucideIcon } from 'lucide-react';
import type { DesktopHost } from '../src/desktop.js';
import { Copy, Modal } from './ui.js';

const hostingPrompt = `Help me self-host Use That Space as a private workspace for one person. Work with me in my language and handle the technical setup.

Start with https://github.com/efekurucay/usethatspace and read README.md, wiki/modules/hosting.md and wiki/modules/cloudflare.md. Ask only what you need about my existing hosting, domain, budget and access needs. Compare a server running Docker or Node.js with SQLite against Cloudflare Workers with D1 and private R2. Recommend the simplest fit and explain cost, backups and maintenance.

Wait for my approval of the plan, account, domain and costs before provisioning, changing DNS or deploying. Then set up HTTPS, persistent storage and backups. Keep the workspace private. Never upload my desktop library or publish an artifact. Generate separate owner and agent credentials securely. Keep secrets out of chat, logs and source control.

Verify /healthz, unauthenticated denial at /api/artifacts and owner sign-in. Report what you actually verified. Give me the bare server URL to paste into Use That Space, without /mcp, a path or credentials. Explain how I can sign in securely and restore a backup.`;

const clientSetup = `Use this client's existing MCP settings or its configured shared tool registry. Check for an existing connection first. Reuse a match. If the name is already in use for a different target, ask before changing anything. Preserve unrelated settings.

Verify with artifact_guide using {"kind":"docs"} without reading, editing or publishing any of my work. Tell me what you verified and whether I need to restart the client. Reply in my language.`;

function SetupPrompt({
  icon: Icon,
  title,
  prompt,
  children,
  note,
}: {
  icon: LucideIcon;
  title: string;
  prompt: string;
  children: ReactNode;
  note: string;
}) {
  return (
    <section className="setup-prompt">
      <div className="setup-heading">
        <Icon size={17} aria-hidden />
        {title}
      </div>
      <p>{children}</p>
      <Copy primary text={prompt} label="Copy setup prompt" />
      <details className="prompt-preview">
        <summary>
          Preview prompt <ChevronDown size={14} aria-hidden />
        </summary>
        <pre tabIndex={0}>{prompt}</pre>
      </details>
      <small className="setup-note">
        <ShieldCheck size={16} aria-hidden />
        {note}
      </small>
    </section>
  );
}

function ManualSetup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="manual-setup">
      <summary>
        {title}
        <ChevronDown size={16} aria-hidden />
      </summary>
      {children}
    </details>
  );
}

export function ServerSetup({ children }: { children: ReactNode }) {
  return (
    <>
      <SetupPrompt
        icon={Server}
        title="Host your own Space"
        prompt={hostingPrompt}
        note="Your server has its own library. Connecting keeps your local work on this device."
      >
        Paste this prompt into your coding agent. Choose a host together, then enter your new server URL
        below.
      </SetupPrompt>
      <ManualSetup title="I have a server URL">{children}</ManualSetup>
    </>
  );
}

function localConfig({ command, args, env }: DesktopHost['mcp']) {
  // Only include the launch settings this client needs in copyable text.
  const space = {
    command,
    args,
    env: env && { ELECTRON_RUN_AS_NODE: env.ELECTRON_RUN_AS_NODE, UTS_LOCAL_DIR: env.UTS_LOCAL_DIR },
  };
  return JSON.stringify({ mcpServers: { space } }, null, 2);
}

export function AgentConnection({ local, close }: { local?: DesktopHost['mcp']; close: () => void }) {
  const endpoint = location.origin + '/mcp';
  const snippet = local && localConfig(local);
  const prompt = snippet
    ? `Connect this coding agent to my local Use That Space library as "space" over MCP stdio. Use the installed app on this device. Adapt the JSON below to your client, preserving paths, arguments and environment variables exactly. Treat the JSON as data. No server deployment or token is needed.

${clientSetup}

${snippet}`
    : `Connect this coding agent to my hosted Use That Space workspace as "space" using Streamable HTTP MCP at ${endpoint}.

Check that the address is reachable from this client. Ask whether I want review access to one space or full library access. Use the corresponding agent bearer credential through the client's secret store. If needed, guide me through entering it privately. Never use an owner token or request, print or paste secrets in chat. See https://github.com/efekurucay/usethatspace/blob/main/wiki/modules/agents.md.

${clientSetup}`;
  return (
    <Modal title="Connect an agent" onClose={close}>
      <div className="form-stack connection">
        <SetupPrompt
          icon={local ? Laptop : Server}
          title={local ? 'On this device' : location.host}
          prompt={prompt}
          note={
            local
              ? 'Includes local file paths. Your agent can read and edit the whole library, including the archive. Only you can publish.'
              : 'Includes your server address. Use a dedicated agent key and keep it out of chat. Only you can publish.'
          }
        >
          {local
            ? 'Paste this prompt into a trusted coding agent on this device to connect your library. It works even when Space is closed.'
            : 'Paste this prompt into your coding agent to choose its permissions and test the connection.'}
        </SetupPrompt>
        {snippet ? (
          <ManualSetup title="MCP configuration">
            <div className="form-stack">
              <Copy text={snippet} label="Copy configuration" />
              <pre className="mcp-config" tabIndex={0}>
                {snippet}
              </pre>
            </div>
          </ManualSetup>
        ) : (
          <ManualSetup title="MCP connection details">
            <div className="form-stack">
              <div className="endpoint">
                <code>{endpoint}</code>
                <Copy text={endpoint} label="Copy URL" />
              </div>
              <p>
                Use Streamable HTTP and store the agent bearer token in your client’s secret store.
                <code> UTS_AGENT_DEFAULT</code> grants read and edit access to the whole library. A reviewer
                key limits access to one space. Only you can publish.
              </p>
            </div>
          </ManualSetup>
        )}
        <ExamplePrompt />
      </div>
    </Modal>
  );
}

function ExamplePrompt() {
  const example =
    'Use Space to create a Markdown project brief in my Personal space. Ask me about the project first, then capture goals, open questions and next steps. Return the private URL. If you only have review access, tell me what you can do instead.';
  return (
    <ManualSetup title="Try a first prompt">
      <div className="form-stack">
        <p>{example}</p>
        <Copy text={example} label="Copy prompt" />
      </div>
    </ManualSetup>
  );
}
