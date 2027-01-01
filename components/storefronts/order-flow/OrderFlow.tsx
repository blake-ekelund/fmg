"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight, Boxes, BriefcaseBusiness, ChevronRight, Flower2, Hand, Leaf,
  ListChecks, PackageCheck, Settings2, Store, Workflow, X, Zap,
} from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { useWorkspaceNav } from "@/components/WorkspaceNav";
import {
  amazon, appliesTo, channels, collection, flowFor, flowSteps, followUp, intake,
  manualSteps, paths, warehouse, warehousePaths,
  type Channel, type Mode, type Path, type StepId,
} from "@/lib/orderFlow";
import styles from "./OrderFlow.module.css";
import { ChannelButton, ChannelCount, LiveOrders, OrderQueue, StepCount, queueTitle, type Queue } from "./LiveOrders";

const sources = { ni: Leaf, sassy: Flower2, faire: Store, markettime: BriefcaseBusiness, amazon: Boxes };
const modes = {
  auto: { label: "Automatic", icon: Zap },
  manual: { label: "Manual", icon: Hand },
  configured: { label: "If enabled", icon: Settings2 },
  partner: { label: "Partner", icon: PackageCheck },
};
const choices: { source: Channel; path: Path }[] = [
  { source: "ni", path: "d2c" }, { source: "ni", path: "wholesale" },
  { source: "sassy", path: "d2c" }, { source: "sassy", path: "wholesale" },
  { source: "faire", path: "faire" }, { source: "markettime", path: "markettime" },
  { source: "amazon", path: "amazon" },
];
type Open = (id: StepId) => void;

function Badge({ mode }: { mode: Mode }) {
  const { icon: Icon, label } = modes[mode];
  return <span className={styles.badge} data-mode={mode}><Icon size={14} aria-hidden />{label}</span>;
}

function Source({ id }: { id: Channel }) {
  const Icon = sources[id];
  return (
    <ChannelButton channel={id}>
      <span><Icon size={21} aria-hidden /></span>
      <span><strong>{channels[id].name}</strong><small>{channels[id].caption}</small><ChannelCount channel={id} /></span>
    </ChannelButton>
  );
}

function Node({ id, open, wide = false }: { id: StepId; open: Open; wide?: boolean }) {
  const step = flowSteps[id];
  return (
    <button type="button" className={styles.node} data-wide={wide} data-step={id}
      onClick={() => open(id)} aria-haspopup="dialog">
      <Badge mode={step.mode} />
      <span className={styles.copy}>
        <strong>{step.title}</strong>
        <span>{step.cue}</span>
      </span>
      <StepCount id={id} />
      <ChevronRight className={styles.chevron} size={16} aria-hidden />
    </button>
  );
}

// A junction connects lane centers (percentages). Strokes stay thin at any
// width. Independent lines never join a bus they don't participate in.
function Junction({ groups }: { groups: [number[], number[]][] }) {
  return (
    <div className={styles.junction} aria-hidden>
      <svg viewBox="0 0 100 20" preserveAspectRatio="none">
        {groups.map(([from, to]) => {
          const all = [...from, ...to];
          return <path key={from[0]} vectorEffect="non-scaling-stroke" d={[
            ...from.map((x) => "M" + x + " 0V10"),
            "M" + Math.min(...all) + " 10H" + Math.max(...all),
            ...to.map((x) => "M" + x + " 10V20"),
          ].join(" ")} />;
        })}
      </svg>
      {groups.flatMap(([, to]) => to.map((x) => <i key={x} style={{ left: x + "%" }} />))}
    </div>
  );
}

function Stack({ ids, open, wide = false }: { ids: StepId[]; open: Open; wide?: boolean }) {
  return (
    <div className={styles.stack}>
      {ids.map((id) => <Node key={id} id={id} open={open} wide={wide} />)}
    </div>
  );
}

const four = [12.5, 37.5, 62.5, 87.5];
function Overview({ open }: { open: Open }) {
  return (
    <section className={styles.chart} aria-label="All five order channels">
      <div className={styles.branches}>
        <section className={styles.pointB} aria-label="Both websites, Faire and MarketTime through Point B">
          <div className={styles.origins}>
            <Source id="ni" /><Source id="sassy" /><Source id="faire" /><Source id="markettime" />
          </div>
          <Junction groups={[[four.slice(0, 2), four.slice(0, 2)], [[62.5], [62.5]], [[87.5], [87.5]]]} />
          <div className={styles.lanes}>
            {warehousePaths.map((p) => <Node key={p} id={intake[p]} open={open} />)}
          </div>
          <Junction groups={[[four, [50]]]} />
          <div className={styles.shared}>
            <div className={styles.laneTitle}>Both sites, Faire and MarketTime</div>
            <Stack ids={warehouse} open={open} wide />
          </div>
          <Junction groups={[[[50], four]]} />
          <div className={styles.lanes}>
            {warehousePaths.map((p) => <Node key={p} id={followUp[p]} open={open} />)}
          </div>
          <Junction groups={[[four.slice(0, 2), [25]], [[62.5], [62.5]], [[87.5], [87.5]]]} />
          <div className={styles.lanes}>
            <Node id={collection.d2c} open={open} />
            <Node id={collection.faire} open={open} />
            <Node id={collection.markettime} open={open} />
          </div>
        </section>
        <section className={styles.fba} aria-label="Separate Amazon FBA settlement path">
          <Source id="amazon" />
          <Junction groups={[[[50], [50]]]} />
          <Node id={intake.amazon} open={open} />
          <Junction groups={[[[50], [50]]]} />
          <div className={styles.independent}>
            <div className={styles.laneTitle}>Amazon only</div>
            <Stack ids={amazon} open={open} />
          </div>
          <div className={styles.longLine} aria-hidden />
          <Node id={collection.amazon} open={open} />
        </section>
      </div>
      <Junction groups={[[[20, 50, 70, 90], [50]]]} />
      <div className={styles.finish}><Node id="bank" open={open} wide /></div>
    </section>
  );
}

function scope(id: StepId) {
  const routes = appliesTo(id);
  if (routes.length === 5) return "All channels";
  if (routes.length === 4) return "Both sites, Faire and MarketTime";
  if (routes.length === 2) return "Both websites";
  return paths[routes[0]];
}

function ManualWork({ path, open }: { path: Path | "all"; open: Open }) {
  const tasks = manualSteps(path);
  return (
    <div className={styles.work}>
      <section>
        <h2 className="app-section-title">Needs attention</h2>
        <OrderQueue queue={{ state: "attention" }} preview />
      </section>
      {(["Operations", "Accounting"] as const).map((owner) => (
        <section key={owner}>
          <h2 className="app-section-title">{owner} checklist</h2>
          {tasks.map((id) => {
            const task = flowSteps[id].task;
            if (!task || task.owner !== owner) return null;
            return (
              <button type="button" className={styles.task} key={id} onClick={() => open(id)} aria-haspopup="dialog">
                <span><small>{scope(id)}</small><strong>{task.when}</strong><StepCount id={id} /></span>
                <span>{task.action}</span>
                <ChevronRight size={16} aria-hidden />
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function StepDialog({ queue, source, close }: { queue: Queue; source?: Channel; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = queue.step;
  const step = id && flowSteps[id];
  const destination = useWorkspaceNav().flatMap((s) => s.items).find((item) => item.href === step?.href?.split("?")[0]);
  const href = step?.href === "/storefronts/purchases" && source ? step.href + "?source=" + source : step?.href;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className={styles.details} aria-labelledby="flow-step-title"
      onCancel={close} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div>
        <div className="flex items-center gap-3">
          {step && <Badge mode={step.mode} />}
          <span className="text-xs text-ink-muted">{id ? scope(id) : "Order Flow"}</span>
          <button className="glass-btn ml-auto" type="button" aria-label="Close details" onClick={close}><X size={16} /></button>
        </div>
        <h2 className="app-section-title mt-4" id="flow-step-title">{queueTitle(queue)}</h2>
        {step && <details className={styles.guide}>
          <summary>How this step works</summary>
          <p className="mt-2 leading-relaxed text-ink-secondary">{step.detail}</p>
          {step.task && (
            <div className={styles.handoff}>
              <strong>{step.task.owner} · {step.task.when}</strong>
              <p>{step.task.action}</p>
            </div>
          )}
        </details>}
        {destination && href && (
          <Link href={href} className="glass-btn mt-3" onClick={close}>Open {destination.label}<ArrowUpRight size={15} /></Link>
        )}
        <OrderQueue queue={queue} />
      </div>
    </dialog>
  );
}

export default function OrderFlow() {
  const [selected, setSelected] = useState("all");
  const [manual, setManual] = useState(false);
  const [queue, setQueue] = useState<Queue | null>(null);
  const open = (step: StepId) => setQueue({ step });
  const route = choices.find(({ source, path }) => selected === source + "-" + path);
  return (
    <div className={styles.page}>
      <PageMeta title="Order Flow" description="Follow orders, shipments and payments from checkout to the bank." />
      <div className={styles.toolbar}>
        <div className={styles.switcher} role="group" aria-label="Display">
          <button type="button" aria-pressed={!manual} onClick={() => setManual(false)}><Workflow size={16} />Flowchart</button>
          <button type="button" aria-pressed={manual} onClick={() => setManual(true)}><ListChecks size={16} />Manual work</button>
        </div>
        <label className={styles.filter}>
          <span>Trace</span>
          <select className="glass-input" value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="all">All five channels</option>
            {choices.map(({ source, path }) => (
              <option key={source + path} value={source + "-" + path}>
                {channels[source].name}{path === "d2c" ? " · D2C" : path === "wholesale" ? " · Wholesale" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      <LiveOrders route={route} open={setQueue}>
        <div className={"glass-card " + styles.canvas}>
          <div className={styles.legend}>
            {!manual && <div>{(Object.keys(modes) as Mode[]).map((mode) => <Badge mode={mode} key={mode} />)}</div>}
            <p>{manual ? "Filter flagged records by team or review the full checklist below." : "Select a channel or step to see orders. Intake and external checks can overlap."}</p>
          </div>
          {manual ? <ManualWork path={route?.path ?? "all"} open={open} /> :
            route ? (
              <section className={styles.single} aria-label={channels[route.source].name + " " + paths[route.path]}>
                <Source id={route.source} />
                <Junction groups={[[[50], [50]]]} />
                <Stack ids={flowFor(route.path)} open={open} wide />
              </section>
            ) : <Overview open={open} />}
        </div>
        {queue && <StepDialog queue={queue} source={route?.source} close={() => setQueue(null)} />}
      </LiveOrders>
    </div>
  );
}
