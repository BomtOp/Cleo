"""Tests for targeted broadcasts, Web Push subscriptions, live Q&A/polls, shift handover notes, and calendar/WhatsApp exports."""


def _fest(ananya):
    return next(e for e in ananya("GET", "/events", 200) if e["status"] == "live")


def test_targeted_broadcast_read_receipts_and_ping(as_):
    ananya, zoya, dev = as_("ananya"), as_("zoya"), as_("dev")
    e = _fest(ananya)

    # Ananya sends a crew-only broadcast
    res = ananya("POST", f"/events/{e['id']}/alerts", 201, json={
        "kind": "news",
        "audience": "crew",
        "title": "Sound check moved to 4 PM",
        "body": "Report to the main stage 15 minutes early.",
    })
    alert_id = res["id"]

    # Organiser sees receipt counts and unacked list
    alerts = ananya("GET", f"/events/{e['id']}/alerts", 200)
    a = next(x for x in alerts if x["id"] == alert_id)
    assert a["audience"] == "crew"
    assert a["total_recipients"] >= 2
    assert a["acked_count"] == 1  # sender auto-acked
    assert len(a["unacked"]) == a["total_recipients"] - 1

    # Dev (crew) acknowledges
    dev("POST", f"/events/{e['id']}/alerts/{alert_id}/ack", 200)
    alerts_after = ananya("GET", f"/events/{e['id']}/alerts", 200)
    a2 = next(x for x in alerts_after if x["id"] == alert_id)
    assert a2["acked_count"] == 2

    # Organiser pings remaining unacked recipients
    pinged = ananya("POST", f"/events/{e['id']}/alerts/{alert_id}/ping", 200)
    assert pinged["pinged"] == a2["total_recipients"] - 2

    # Zoya (guest) cannot ping
    assert zoya("POST", f"/events/{e['id']}/alerts/{alert_id}/ping").status_code == 403


def test_web_push_subscription_lifecycle(as_):
    zoya = as_("zoya")
    pk = zoya("GET", "/push/public-key", 200)
    assert "enabled" in pk

    assert zoya("GET", "/push/status", 200)["subscribed"] is False
    sub = {
        "endpoint": "https://push.example.test/sub/1234567890",
        "p256dh": "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
        "auth": "tBHItJI5svbpez7KI4CCXg",
    }
    zoya("POST", "/push/subscribe", 201, json=sub)
    assert zoya("GET", "/push/status", 200)["subscribed"] is True

    zoya("DELETE", "/push/subscribe", 200, json={"endpoint": sub["endpoint"]})
    assert zoya("GET", "/push/status", 200)["subscribed"] is False


def test_live_speaker_qa_and_audience_polls(as_):
    ananya, zoya, dev = as_("ananya"), as_("zoya"), as_("dev")
    e = _fest(ananya)

    # Zoya asks a live question
    q_res = zoya("POST", f"/events/{e['id']}/qa/questions", 201, json={
        "text": "Will the slides and code repo be shared after the keynote?",
    })
    qid = q_res["id"]

    # Dev upvotes it; toggling again removes vote
    assert dev("POST", f"/events/{e['id']}/qa/questions/{qid}/vote", 200)["voted"] is True
    board = zoya("GET", f"/events/{e['id']}/qa", 200)
    q = next(x for x in board["questions"] if x["id"] == qid)
    assert q["votes"] == 2  # Zoya (auto) + Dev

    # Only organiser can mark it live/answered
    assert zoya("POST", f"/events/{e['id']}/qa/questions/{qid}/status", json={"status": "live"}).status_code == 403
    ananya("POST", f"/events/{e['id']}/qa/questions/{qid}/status", 200, json={"status": "live"})
    ananya("POST", f"/events/{e['id']}/qa/questions/{qid}/status", 200, json={"status": "answered"})

    # Organiser creates a live poll, attendees vote, organiser closes it
    p_res = ananya("POST", f"/events/{e['id']}/qa/polls", 201, json={
        "question": "Which workshop track next?",
        "options": ["AI Agents", "Systems Design", "Mobile UI"],
    })
    pid = p_res["id"]
    zoya("POST", f"/events/{e['id']}/qa/polls/{pid}/vote", 200, json={"option_index": 0})
    dev("POST", f"/events/{e['id']}/qa/polls/{pid}/vote", 200, json={"option_index": 2})

    board2 = zoya("GET", f"/events/{e['id']}/qa", 200)
    poll = next(x for x in board2["polls"] if x["id"] == pid)
    assert poll["counts"] == [1, 0, 1]
    assert poll["my_vote"] == 0

    ananya("POST", f"/events/{e['id']}/qa/polls/{pid}/close", 200)
    assert zoya("POST", f"/events/{e['id']}/qa/polls/{pid}/vote", json={"option_index": 1}).status_code == 409


def test_shift_handover_notes(as_):
    ananya, zoya = as_("ananya"), as_("zoya")
    e = _fest(ananya)
    tasks = ananya("GET", f"/events/{e['id']}/plan", 200)["tasks"]
    tid = tasks[0]["id"]

    # Unrelated guest cannot read or post handover notes
    assert zoya("GET", f"/events/{e['id']}/tasks/{tid}/notes").status_code == 403

    # Organiser leaves an urgent handover note
    n_res = ananya("POST", f"/events/{e['id']}/tasks/{tid}/notes", 201, json={
        "text": "Mic 2 battery is low — spare AAs are in the green box.",
        "urgent": True,
    })
    nid = n_res["id"]

    notes = ananya("GET", f"/events/{e['id']}/tasks/{tid}/notes", 200)
    assert len(notes) == 1
    assert notes[0]["urgent"] is True
    assert notes[0]["resolved"] is False

    ananya("POST", f"/events/{e['id']}/tasks/{tid}/notes/{nid}/resolve", 200)
    notes2 = ananya("GET", f"/events/{e['id']}/tasks/{tid}/notes", 200)
    assert notes2[0]["resolved"] is True


def test_calendar_ics_and_whatsapp_summary(as_):
    ananya, guest = as_("ananya"), as_()
    e = _fest(ananya)

    ics = guest("GET", f"/public/events/{e['slug']}/calendar.ics")
    assert ics.status_code == 200
    assert "text/calendar" in ics.headers["content-type"]
    assert "BEGIN:VCALENDAR" in ics.text
    assert f"SUMMARY:{e['name']}" in ics.text

    wa = guest("GET", f"/public/events/{e['slug']}/whatsapp", 200)
    assert f"*{e['name']}*" in wa["text"]
    assert f"/e/{e['slug']}" in wa["text"]
