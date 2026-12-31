"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { nameOf, type Inbox, type Room } from "@/lib/chat";
import { typingTag, typingLifetime, typingText } from "@/lib/chatTyping";
import { chatFetch, useTeamChat } from "./TeamChatProvider";

export function useTyping(room: Room, inbox: Inbox) {
  const { onTyping } = useTeamChat();
  const [active, setActive] = useState<string[]>([]);
  const sent = useRef(0);
  const last = useRef(Promise.resolve());
  const enabled = room.kind !== "board" && room.members.length>1;
  const members = room.members.filter(id => id !== inbox.me).join(",");
  const indicate = useCallback((typing: boolean) => {
    if (!enabled) return;
    const now = Date.now();
    if (typing ? now - sent.current < 1900 : !sent.current) return;
    sent.current = typing ? now : 0;
    // Serialize starts/stops so a trailing start can't revive an ended reply.
    last.current = last.current.then(async () => {
      if (typing && (now !== sent.current || document.hidden)) return;
      await chatFetch("/api/chat", {action:"typing", room:room.id, active:typing});
    }).catch(() => {});
  },[enabled,room.id]);

  useEffect(() => {
    if (!enabled || !members) return;
    const lookup = new Map<string,string>();
    const until = new Map<string,number>();
    const latest = new Map<string,number>();
    const timers = new Map<string,ReturnType<typeof setTimeout>>();
    for (const id of members.split(",")) {
      void typingTag(inbox.signal,room.id,id).then(tag => lookup.set(tag,id)).catch(() => {});
    }
    function update() { setActive([...until.keys()]); }
    const off = onTyping(({tag,active,at}) => {
      const id = lookup.get(tag);
      if (!id || (latest.get(id) || 0) > at) return;
      latest.set(id,at);
      clearTimeout(timers.get(id));
      if (active) {
        until.set(id,at);
        timers.set(id,setTimeout(() => { until.delete(id); update(); },typingLifetime));
      } else until.delete(id);
      update();
    });
    function hide() {
      if (document.hidden) { indicate(false); until.clear(); update(); }
    }
    document.addEventListener("visibilitychange",hide);
    return () => {
      off(); indicate(false);
      for (const timer of timers.values()) clearTimeout(timer);
      document.removeEventListener("visibilitychange",hide);
    };
  },[enabled, members, inbox.signal, room.id, indicate, onTyping]);
  return { indicate, typing:typingText(active.map(id => nameOf(inbox,id))) };
}
