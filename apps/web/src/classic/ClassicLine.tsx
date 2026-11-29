import { memo, type ReactNode } from "react";
import { LineKind, type Line } from "../irc/state/types.ts";
import { Formatted } from "../ui/Formatted.tsx";
import { hhmm } from "../ui/format.ts";

interface RowProps {
  readonly time: number;
  readonly lead: ReactNode;
  readonly children: ReactNode;
}

/** irssi indents wrapped lines under the text, after the timestamp and nick. */
function Row({ time, lead, children }: RowProps) {
  return (
    <div className="flex">
      <span className="shrink-0 whitespace-pre">
        {hhmm(time)} {lead}
      </span>
      <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{children}</span>
    </div>
  );
}

const DASH = (
  <>
    <span className="text-term-blue">-</span>!<span className="text-term-blue">-</span>{" "}
  </>
);

interface LineProps {
  readonly line: Line;
}

interface ChildrenProps {
  readonly children: ReactNode;
}

const Hi = ({ children }: ChildrenProps) => <span className="text-term-bcyan">{children}</span>;
const Cy = ({ children }: ChildrenProps) => <span className="text-term-cyan">{children}</span>;
const B = ({ children }: ChildrenProps) => <span className="font-bold">{children}</span>;
const Reason = ({ children }: ChildrenProps) => (children === "" ? null : <> [<Formatted text={String(children)} />]</>);

interface HostProps {
  readonly userhost: string;
}

function Host({ userhost }: HostProps) {
  return userhost === "" ? null : (
    <>
      [<Cy>{userhost}</Cy>]{" "}
    </>
  );
}

function Event({ line }: LineProps): ReactNode {
  switch (line.kind) {
    case LineKind.Join:
      return <><Hi>{line.nick}</Hi> <Host userhost={line.userhost} />has joined <B>{line.channel}</B></>;
    case LineKind.Part:
      return <><Cy>{line.nick}</Cy> <Host userhost={line.userhost} />has left <B>{line.channel}</B><Reason>{line.reason}</Reason></>;
    case LineKind.Quit:
      return <><Cy>{line.nick}</Cy> <Host userhost={line.userhost} />has quit<Reason>{line.reason}</Reason></>;
    case LineKind.Kick:
      return <><Hi>{line.nick}</Hi> was kicked from <B>{line.channel}</B> by <B>{line.by}</B><Reason>{line.reason}</Reason></>;
    case LineKind.Nick:
      return line.self ? <>You're now known as <Hi>{line.next}</Hi></> : <><Cy>{line.nick}</Cy> is now known as <Hi>{line.next}</Hi></>;
    case LineKind.Topic:
      return <><B>{line.nick}</B> changed the topic of <B>{line.channel}</B> to: <Formatted text={line.text} /></>;
    case LineKind.Mode:
      return <>mode/<Cy>{line.target}</Cy> [{line.modes}] by <B>{line.by}</B></>;
    case LineKind.Error:
      return <span className="text-term-red"><Formatted text={line.text} /></span>;
    case LineKind.Info:
      return <Formatted text={line.text} />;
  }

  return null;
}

interface NamesProps {
  readonly line: Extract<Line, { kind: typeof LineKind.Names }>;
}

function Names({ line }: NamesProps) {
  const width = Math.max(0, ...line.names.map((n) => n.replace(/^[^A-Za-z[\]\\`^{}|_]/, "").length));

  return (
    <>
      <Row time={line.time} lead="">
        <span className="text-term-green">[Users </span>
        <span className="text-term-bgreen">{line.channel}</span>
        <span className="text-term-green">]</span>
      </Row>
      <Row time={line.time} lead="">
        {line.names.map((entry) => {
          const prefix = /^[^A-Za-z[\]\\`^{}|_]/.test(entry) ? entry.charAt(0) : " ";
          const nick = prefix === " " ? entry : entry.slice(1);
          const colour = prefix === "@" ? "text-term-bgreen" : prefix === "+" ? "text-term-yellow" : "";

          return (
            <span key={entry} className="inline-block whitespace-pre">
              <span className="text-term-grey">[</span>
              <span className={`font-bold ${colour}`}>{prefix}</span>
              {nick.padEnd(width)}
              <span className="text-term-grey">]</span>{" "}
            </span>
          );
        })}
      </Row>
      {line.total && (
        <Row time={line.time} lead={DASH}>
          Irssi: {line.channel}: {line.total}
        </Row>
      )}
    </>
  );
}

interface ClassicLineProps {
  readonly line: Line;
  /** In queries irssi shows the other nick in red. */
  readonly query: boolean;
}

export const ClassicLine = memo(function ClassicLine({ line, query }: ClassicLineProps) {
  if (line.kind === LineKind.Names) return <Names line={line} />;

  if (line.kind === LineKind.Message || line.kind === LineKind.Notice || line.kind === LineKind.Action) {
    const nickClass = line.self ? "text-term-white" : query ? "text-term-red" : line.highlight ? "text-term-yellow" : "";

    if (line.kind === LineKind.Action) {
      return <Row time={line.time} lead={<span className="text-term-white"> * {line.nick} </span>}><Formatted text={line.text} /></Row>;
    }

    if (line.kind === LineKind.Notice) {
      const lead = <><span className="text-term-grey">-</span><span className="text-term-magenta">{line.nick}</span><span className="text-term-grey">-</span> </>;

      return <Row time={line.time} lead={lead}><Formatted text={line.text} /></Row>;
    }

    const lead = <><span className="text-term-grey">&lt;</span>{line.prefix || " "}<span className={nickClass}>{line.nick}</span><span className="text-term-grey">&gt;</span> </>;

    return <Row time={line.time} lead={lead}><Formatted text={line.text} /></Row>;
  }

  return <Row time={line.time} lead={DASH}><Event line={line} /></Row>;
});
