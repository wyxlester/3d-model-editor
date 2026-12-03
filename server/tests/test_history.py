"""The ship's history: how each version came about, undos, and restoring an older version."""
from app.agent import ScriptedAgent
from conftest import create_ready, wait_job

RAISE = ("set_part_override", {"part": "Roof__Searchlight", "override": {"offset_m": [0, 0, 0.5]}})


def changed(c):
    """A ship with v1 (first build), v2 (a comment's change) and v3 (a direct edit)."""
    p = create_ready(c)
    body = c.post(f"/api/projects/{p['id']}/pins", json={"part": "Roof__Searchlight", "text": "up"}).json()
    wait_job(c, body["job_id"])
    r = c.post(f"/api/projects/{p['id']}/spec", json={"patch": {"overrides": {"Mast__Main": {"hidden": True}}}})
    assert wait_job(c, r.json()["job_id"])["status"] == "done"
    return p["id"], body["pin"]["id"]


def project(c, pid):
    return c.get(f"/api/projects/{pid}").json()


def test_each_version_records_how_it_was_made(make_client):
    c = make_client(agent=ScriptedAgent([RAISE, ("rebuild", {})]))
    pid, pin = changed(c)
    v1, v2, v3 = project(c, pid)["versions"]
    assert v1["source"] == "first"
    assert (v2["source"], v2["pin_id"], v2["part"]) == ("comment", pin, "Roof__Searchlight")
    assert (v3["source"], v3["part"]) == ("edit", "Mast__Main")


def test_chat_change_is_recorded_as_chat(make_client):
    c = make_client(agent=ScriptedAgent([RAISE, ("rebuild", {})]))
    p = create_ready(c)
    wait_job(c, c.post(f"/api/projects/{p['id']}/chat", json={"message": "raise the light"}).json()["job_id"])
    assert project(c, p["id"])["versions"][1]["source"] == "chat"


def test_undo_is_recorded(make_client):
    c = make_client(agent=ScriptedAgent([RAISE, ("rebuild", {})]))
    pid, _ = changed(c)
    c.post(f"/api/projects/{pid}/undo")
    events = project(c, pid)["events"]
    assert [(e["kind"], e["from"], e["to"]) for e in events] == [("undo", 3, 2)]
    assert events[0]["at"]


def test_undo_with_nothing_to_undo_records_nothing(make_client):
    c = make_client()
    p = create_ready(c)
    c.post(f"/api/projects/{p['id']}/undo")
    assert project(c, p["id"])["events"] == []


def test_restore_adds_a_version_and_removes_nothing(make_client):
    c = make_client(agent=ScriptedAgent([RAISE, ("rebuild", {})]))
    pid, _ = changed(c)
    before = project(c, pid)
    r = c.post(f"/api/projects/{pid}/versions/1/restore")
    assert r.status_code == 200, r.text
    after = r.json()["project"]
    assert after["version"] == 4 and after["versions"][:3] == before["versions"]
    new = after["versions"][3]
    assert (new["source"], new["from"], new["summary"], new["ok"]) == ("restore", 1, "Restored v1", True)
    assert "Mast__Main" not in (after["spec"].get("overrides") or {})
    assert "Roof__Searchlight" not in (after["spec"].get("overrides") or {})
    assert c.get(after["model_url"]).content == c.get(f"/api/projects/{pid}/versions/1/model.glb").content
    assert after["undo_to"] == 3  # a restore can itself be undone


def test_restore_refuses_current_missing_and_failed_versions(make_client):
    c = make_client(agent=ScriptedAgent([("set_params", {"patch": {"fail": "keel"}}), ("rebuild", {})]))
    p = create_ready(c)
    wait_job(c, c.post(f"/api/projects/{p['id']}/chat", json={"message": "break it"}).json()["job_id"])
    assert c.post(f"/api/projects/{p['id']}/versions/1/restore").status_code == 409
    assert c.post(f"/api/projects/{p['id']}/versions/9/restore").status_code == 404
    assert c.post(f"/api/projects/{p['id']}/versions/2/restore").status_code == 400
    assert [v["n"] for v in project(c, p["id"])["versions"]] == [1, 2, 3]  # no restore added one
