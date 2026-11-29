import { Component, type ErrorInfo, type ReactNode } from "react";
import { defined } from "@nosplit/protocol";
import { ClassicLine } from "../classic/ClassicLine.tsx";
import type { IrcClient } from "../irc/client/client.ts";
import { findWindow, STATUS_ID } from "../irc/state/state.ts";
import { useClientState } from "./hooks.ts";

interface ClientProps {
  readonly client: IrcClient;
}

/** The status window alone, plain: what's left to show once a skin fails to render. */
function StatusLog({ client }: ClientProps) {
  const status = defined(findWindow(useClientState(client), STATUS_ID), "the status window always exists");

  return (
    <div role="log" aria-label="Messages in status" className="h-dvh overflow-y-auto bg-term-bg font-term text-sm text-term-fg">
      {status.lines.map((line) => (
        <ClassicLine key={line.id} line={line} query={false} />
      ))}
    </div>
  );
}

interface BoundaryProps extends ClientProps {
  readonly children: ReactNode;
}

interface BoundaryState {
  readonly failed: boolean;
}

/** A render error is reported to the status window, which then replaces the broken view instead of a blank page. */
export class StatusFallback extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.client.report(error);
    // Production builds log the error without the component stack.
    console.error(info.componentStack);
  }

  override render(): ReactNode {
    return this.state.failed ? <StatusLog client={this.props.client} /> : this.props.children;
  }
}
