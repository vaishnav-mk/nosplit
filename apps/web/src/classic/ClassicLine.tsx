import { memo, type ReactNode } from "react";
import { match, P } from "ts-pattern";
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

type EventLine = Exclude<Line, { kind: typeof LineKind.Message | typeof LineKind.Action | typeof LineKind.Notice | typeof LineKind.Names }>;

interface EventProps {
  readonly line: EventLine;
}

function Event({ line }: EventProps): ReactNode {
  return match(line)
    .with({ kind: LineKind.Join }, (l) => <><Hi>{l.nick}</Hi> <Host userhost={l.userhost} />has joined <B>{l.channel}</B></>)
    .with({ kind: LineKind.Part }, (l) => <><Cy>{l.nick}</Cy> <Host userhost={l.userhost} />has left <B>{l.channel}</B><Reason>{l.reason}</Reason></>)
    .with({ kind: LineKind.Quit }, (l) => <><Cy>{l.nick}</Cy> <Host userhost={l.userhost} />has quit<Reason>{l.reason}</Reason></>)
    .with({ kind: LineKind.Kick }, (l) => <><Hi>{l.nick}</Hi> was kicked from <B>{l.channel}</B> by <B>{l.by}</B><Reason>{l.reason}</Reason></>)
    .with({ kind: LineKind.Nick }, (l) => (l.self ? <>You're now known as <Hi>{l.next}</Hi></> : <><Cy>{l.nick}</Cy> is now known as <Hi>{l.next}</Hi></>))
    .with({ kind: LineKind.Topic }, (l) => <><B>{l.nick}</B> changed the topic of <B>{l.channel}</B> to: <Formatted text={l.text} /></>)
    .with({ kind: LineKind.Mode }, (l) => <>mode/<Cy>{l.target}</Cy> [{l.modes}] by <B>{l.by}</B></>)
    .with({ kind: LineKind.Error }, (l) => <span className="text-term-red"><Formatted text={l.text} /></span>)
    .with({ kind: LineKind.Info }, (l) => <Formatted text={l.text} />)
    .exhaustive();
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
  return match(line)
    .with({ kind: LineKind.Names }, (l) => <Names line={l} />)
    .with({ kind: LineKind.Action }, (l) => <Row time={l.time} lead={<span className="text-term-white"> * {l.nick} </span>}><Formatted text={l.text} /></Row>)
    .with({ kind: LineKind.Notice }, (l) => {
      const lead = <><span className="text-term-grey">-</span><span className="text-term-magenta">{l.nick}</span><span className="text-term-grey">-</span> </>;

      return <Row time={l.time} lead={lead}><Formatted text={l.text} /></Row>;
    })
    .with({ kind: LineKind.Message }, (l) => {
      const nickClass = l.self ? "text-term-white" : query ? "text-term-red" : l.highlight ? "text-term-yellow" : "";
      const lead = <><span className="text-term-grey">&lt;</span>{l.prefix || " "}<span className={nickClass}>{l.nick}</span><span className="text-term-grey">&gt;</span> </>;

      return <Row time={l.time} lead={lead}><Formatted text={l.text} /></Row>;
    })
    .with({ kind: P.union(LineKind.Join, LineKind.Part, LineKind.Quit, LineKind.Kick, LineKind.Nick, LineKind.Topic, LineKind.Mode, LineKind.Info, LineKind.Error) }, (l) => <Row time={l.time} lead={DASH}><Event line={l} /></Row>)
    .exhaustive();
});
