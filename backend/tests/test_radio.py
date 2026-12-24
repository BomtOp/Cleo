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


def test_a_clip_can_only_be_sound(as_):
    """A clip served as a web page would run in the listener's browser, signed in as them."""
    ananya, dev = as_("ananya"), as_("dev")
    url = f"/events/{_fest(ananya)['id']}/radio/transmit"
    clip = {"kind": "voice", "duration_ms": 900, "audio_b64": base64.b64encode(b"<script>alert(1)</script>").decode()}
    assert dev("POST", url, json={**clip, "mime_type": "text/html"}).status_code in (400, 422)
    dev("POST", url, 201, json={**clip, "mime_type": "audio/mp4"})


def test_channels_and_calls_stay_inside_the_event(as_):
    ananya, dev, zoya = as_("ananya"), as_("dev"), as_("zoya")
    base = f"/events/{_fest(ananya)['id']}/radio"
    assert dev("GET", f"{base}?channel=made-up").status_code == 404
    assert dev("POST", f"{base}/transmit", json={"channel": "made-up", "kind": "code", "text": "Copy that"}).status_code == 404
    sig = {"channel": "all", "to_user_id": zoya("GET", "/me", 200)["id"], "kind": "offer", "payload": "{}"}
    assert dev("POST", f"{base}/signal", json=sig).status_code == 403  # a guest isn't on the radio
    assert dev("POST", f"{base}/signal", json={**sig, "to_user_id": 999999}).status_code in (403, 404)


def test_joining_again_skips_the_last_calls_messages(as_):
    ananya, dev = as_("ananya"), as_("dev")
    base = f"/events/{_fest(ananya)['id']}/radio"
    ids = {who: call("GET", "/me", 200)["id"] for who, call in (("ananya", ananya), ("dev", dev))}
    on = {"channel": "all", "in_call": True}
    ananya("POST", f"{base}/presence", 200, json=on)
    assert sorted(dev("POST", f"{base}/presence", 200, json=on)["on_call"]) == sorted(ids.values())
    ananya("POST", f"{base}/signal", 201, json={"channel": "all", "to_user_id": ids["dev"], "kind": "offer", "payload": "{}"})
    dev("POST", f"{base}/presence", 200, json={**on, "in_call": False})
    last = dev("POST", f"{base}/presence", 200, json=on)["last"]
    assert dev("GET", f"{base}/signals?channel=all&after={last}", 200) == []


def test_old_clips_make_room_for_new_ones(as_, monkeypatch):
    from app.api import radio
    monkeypatch.setattr(radio, "KEEP_CLIPS", 2)
    ananya = as_("ananya")
    base = f"/events/{_fest(ananya)['id']}/radio"
    clip = {"kind": "voice", "mime_type": "audio/webm", "audio_b64": base64.b64encode(b"sound").decode()}
    ids = [ananya("POST", f"{base}/transmit", 201, json=clip)["id"] for _ in range(4)]
    kept = {t["id"]: t["has_audio"] for t in ananya("GET", base, 200)["transmissions"]}
    assert [kept[i] for i in ids] == [False, False, True, True]


def test_the_phone_gets_a_link_to_a_clip_only_for_crew(as_):
    ananya, zoya = as_("ananya"), as_("zoya")
    base = f"/events/{_fest(ananya)['id']}/radio"
    clip = {"channel": "organisers", "kind": "voice", "mime_type": "audio/webm", "audio_b64": base64.b64encode(b"sound").decode()}
    tx = ananya("POST", f"{base}/transmit", 201, json=clip)["id"]
    assert zoya("POST", f"/files/radio/{tx}").status_code == 403
    assert as_("dev")("POST", f"/files/radio/{tx}").status_code == 403
    assert as_()("GET", ananya("POST", f"/files/radio/{tx}", 200)["path"]).content == b"sound"


def test_mistakes_get_a_plain_answer(as_):
    ananya = as_("ananya")
    url = f"/events/{_fest(ananya)['id']}/radio/transmit"
    for bad in ({"kind": "voice"}, {"kind": "voice", "audio_b64": "not base64!"}, {"kind": "text", "text": "  "},
                {"kind": "voice", "audio_b64": base64.b64encode(b"x" * 800_000).decode()}):
        r = ananya("POST", url, json=bad)
        assert r.status_code in (400, 422) and r.json()["message"]
