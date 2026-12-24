"""Tests for Team Radio: walkie-talkie PTT voice clips, quick radio codes, presence, and WebRTC call signaling."""
import base64


def _fest(ananya):
    return next(e for e in ananya("GET", "/events", 200) if e["status"] == "live")


def test_radio_is_crew_only_and_organisers_channel_is_private(as_):
    ananya, dev, zoya = as_("ananya"), as_("dev"), as_("zoya")
    e = _fest(ananya)

    # Guest cannot tune in
    assert zoya("GET", f"/events/{e['id']}/radio").status_code == 403

    # Volunteer can tune into All crew, but not Organisers channel
    r = dev("GET", f"/events/{e['id']}/radio?channel=all", 200)
    assert r["channel"] == "all"
    assert r["can_priority"] is False
    assert dev("GET", f"/events/{e['id']}/radio?channel=organisers").status_code == 403

    # Organiser can tune into Organisers channel
    r_org = ananya("GET", f"/events/{e['id']}/radio?channel=organisers", 200)
    assert r_org["can_priority"] is True


def test_radio_ptt_voice_clip_and_quick_codes(as_):
    ananya, dev = as_("ananya"), as_("dev")
    e = _fest(ananya)

    # Send a quick radio code
    ananya("POST", f"/events/{e['id']}/radio/transmit", 201, json={
        "channel": "all",
        "kind": "code",
        "text": "Copy that",
        "priority": True,
    })

    # Send a push-to-talk voice clip
    fake_audio = b"OggS\x00\x02fake-opus-voice-clip"
    tx = dev("POST", f"/events/{e['id']}/radio/transmit", 201, json={
        "channel": "all",
        "kind": "voice",
        "text": "Mic check at Main Stage",
        "mime_type": "audio/webm",
        "duration_ms": 2400,
        "audio_b64": base64.b64encode(fake_audio).decode(),
    })

    state = ananya("GET", f"/events/{e['id']}/radio?channel=all", 200)
    assert len(state["transmissions"]) == 2
    voice_tx = next(t for t in state["transmissions"] if t["id"] == tx["id"])
    assert voice_tx["has_audio"] is True
    assert voice_tx["duration_ms"] == 2400

    # Audio bytes stream back properly
    audio_resp = ananya("GET", f"/events/{e['id']}/radio/audio/{tx['id']}")
    assert audio_resp.status_code == 200
    assert audio_resp.content == fake_audio


def test_radio_call_presence_and_webrtc_signaling(as_):
    ananya, dev = as_("ananya"), as_("dev")
    e = _fest(ananya)

    ananya_id = ananya("GET", f"/events/{e['id']}/radio?channel=all", 200)["me"]["id"]
    dev_id = dev("GET", f"/events/{e['id']}/radio?channel=all", 200)["me"]["id"]

    # Both join live voice call on channel "all"
    ananya("POST", f"/events/{e['id']}/radio/presence", 200, json={"channel": "all", "in_call": True, "muted": False})
    dev("POST", f"/events/{e['id']}/radio/presence", 200, json={"channel": "all", "in_call": True, "muted": True})

    state = ananya("GET", f"/events/{e['id']}/radio?channel=all", 200)
    assert state["in_call_count"] == 2

    # Ananya sends a WebRTC offer to Dev
    sig = ananya("POST", f"/events/{e['id']}/radio/signal", 201, json={
        "channel": "all",
        "to_user_id": dev_id,
        "kind": "offer",
        "payload": '{"type":"offer","sdp":"v=0..."}',
    })
    assert sig["id"] > 0

    # Dev polls and receives the offer
    polled = dev("GET", f"/events/{e['id']}/radio/signals?channel=all&after=0", 200)
    assert len(polled) == 1
    assert polled[0]["from_user_id"] == ananya_id
    assert polled[0]["kind"] == "offer"

    # Polling with after=sig_id returns empty
    assert dev("GET", f"/events/{e['id']}/radio/signals?channel=all&after=" + str(sig["id"]), 200) == []
