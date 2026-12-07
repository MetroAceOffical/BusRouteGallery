"""复验首版线网。只读本地 JSON，无需密钥或第三方依赖。"""

import json
import math
from collections import defaultdict
from pathlib import Path


VERSION = "2026-12-07.3"
ROOT = Path(__file__).resolve().parents[1] / "data" / "changzhou-brt" / VERSION


def read(name, directory=ROOT):
    return json.loads((directory / name).read_text(encoding="utf-8"))


def index(rows):
    result = {row["id"]: row for row in rows}
    assert len(result) == len(rows), "ID 重复"
    return result


def xy(point):
    return point[0] * 94700, point[1] * 111200


def segment_distance(point, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = 0 if a == b else max(0, min(1, ((point[0]-a[0])*dx + (point[1]-a[1])*dy) / (dx*dx+dy*dy)))
    return math.hypot(point[0] - a[0] - t*dx, point[1] - a[1] - t*dy)


def check_shape(direction, platforms):
    shape = direction["shape"]
    coords = shape["coordinates"]
    assert shape["type"] == "LineString" and len(set(map(tuple, coords))) >= 2
    assert all(118 < lng < 122 and 30 < lat < 33 for lng, lat in coords)
    for part in shape["sections"]:
        assert 0 <= part["fromVertex"] < part["toVertex"] < len(coords)
    path = [xy(p) for p in coords]
    segments = list(zip(path, path[1:]))
    calls = direction["platformIds"]
    cursor = 0
    exceptions = []
    for i, pid in enumerate(calls):
        position = platforms[pid]["location"]
        if position is None:
            continue
        point = xy(position)
        if i in (0, len(calls) - 1):
            distance = math.dist(point, path[0 if i == 0 else -1])
        else:
            distances = [segment_distance(point, a, b) for a, b in segments[cursor:]]
            nearest = min(distances)
            # 环行、回折段优先取第一次到站，后面的站沿同一方向继续匹配。
            j = next((j for j, d in enumerate(distances) if d < min(nearest + 15, 45)),
                     distances.index(nearest))
            distance = distances[j]
            if distance <= 160:
                cursor += j
        if distance > 160:
            exceptions.append((direction["id"], direction["stopNames"][i], round(distance)))
    return exceptions


def check_coverage(network, scope):
    routes, dirs, platforms = (index(network[k]) for k in ("routes", "directions", "platforms"))
    metro, rail = index(network["metroStops"]), index(network["metroLines"])
    sources = index(scope["sources"])
    ledger = {s["routeId"]: s for s in scope["routes"]}
    assert network["version"] == scope["version"] == VERSION
    assert network["dataKind"] == "operational-baseline"
    assert len(ledger) == len(scope["routes"]) and routes.keys() == ledger.keys()
    decisions = {c["label"]: c["decision"] for c in scope["otherCandidates"]}
    owner_exclusions = {"B1区间", "H3", "H4", "38", "551", "301", "901", "902", "903", "904", "39", "88", "223", "329"}
    assert all(decisions[n] in ("outside", "deferred-by-owner", "temporarily-suspended") for n in owner_exclusions)
    assert not ({"cz-bus-b1-short"} | {"cz-bus-" + n.lower() for n in owner_exclusions}) & routes.keys()
    assert {"cz-bus-h1", "cz-bus-h2", "cz-bus-94", "cz-bus-98"} <= routes.keys()
    assert set(dirs) == {did for r in routes.values() for did in r["directionIds"]}
    calls, boarding = defaultdict(set), defaultdict(set)
    exceptions = []
    for key, route in routes.items():
        row = ledger[key]
        assert route["directionIds"] == row["directionIds"] and route["name"] == row["label"]
        assert len(set(route["directionIds"])) == (1 if route["name"] in ("H1路", "H2路") else 2)
        assert all(s.startswith("https://") or s in sources for s in row["sourceIds"])
        actual_brt = set()
        for did in route["directionIds"]:
            direction = dirs[did]
            stops, names = direction["platformIds"], direction["stopNames"]
            assert direction["routeId"] == key and len(names) == len(stops) >= 2
            assert (direction["fromName"], direction["toName"]) == (names[0], names[-1])
            for i, (pid, name) in enumerate(zip(stops, names)):
                calls[pid].add(did)
                if i < len(stops) - 1 and "下客" not in name:
                    boarding[pid].add(key)
                if platforms[pid]["kind"] == "brt":
                    actual_brt.add((did, pid))
            exceptions.extend(check_shape(direction, platforms))
        assert actual_brt == {(c["directionId"], c["platformId"]) for c in row["qualifyingCalls"]}
        assert actual_brt or route["category"] == "system" or route["inclusion"] == "normally-qualifies"
    assert platforms.keys() == calls.keys()
    for pid, p in platforms.items():
        assert set(p["directionIds"]) == calls[pid] and set(p["boardableRouteIds"]) == boarding[pid]
        assert set(p["routeIds"]) == {dirs[did]["routeId"] for did in calls[pid]}
        assert set(p["metroStopIds"]) <= metro.keys()
    assert all(set(m["lineIds"]) <= rail.keys() for m in metro.values())
    gaps = next(i["items"] for i in scope["issues"] if i["kind"] == "platform-location")
    assert {g["platformId"] for g in gaps} == {p for p in platforms if platforms[p]["location"] is None}
    assert sorted(exceptions) == sorted((e["directionId"], e["stopName"], e["distanceMetres"])
                                        for e in scope["shapeOrderExceptions"])
    assert all(dirs[did]["shape"]["status"] == "endpoint-unresolved" for did, _, _ in exceptions)
    for ref in scope["b2TerminalReview"]["references"]:
        d = dirs[ref["directionId"]]
        i = ref["stopIndex"]
        p = platforms[d["platformIds"][i]]
        assert p["name"] == "天宁教育小镇" and p["id"] == ref["platformId"]
        assert p["locationStatus"] == "screenshot-estimate" and p["travelBearing"] == "西行"
        assert (ROOT / sources[p["locationSource"]]["url"]).is_file()
        path = d["shape"]["coordinates"]
        a, b = path[:2] if i == 0 else path[-2:]
        assert p["location"] == (a if i == 0 else b) and b[0] < a[0]
    for d in (dirs[did] for did in routes["cz-bus-3511"]["directionIds"]):
        assert "虹西路漕溪路" not in d["stopNames"] and d["stopNames"].count("虹西路牛溪路") == 1
    assert all(p["name"] != "虹西路漕溪路" for p in platforms.values())
    southbound = dirs["cz-dir-320400010635"]["stopNames"]
    stop = southbound.index("龙江路东海路")
    assert southbound[stop - 1:stop + 2] == ["高田村[春江镇]", "龙江路东海路", "龙江路赣江路"]
    for review in scope["platformLocationReviews"]:
        p = platforms[review["platformId"]]
        assert review["directionId"] in p["directionIds"]
        assert review["location"] == p["location"] and p["locationStatus"] == "screenshot-estimate"
        assert review["sourceId"] == p["locationSource"] and p["locationSource"] in sources
    east, west = (next(p for p in platforms.values() if p["name"] == "站南路兰陵路"
                       and p["directionIds"] == [did])
                  for did in ("cz-dir-320400010972", "cz-dir-320400010971"))
    assert (east["travelBearing"], west["travelBearing"]) == ("东行", "西行")
    assert 1 < math.dist(xy(east["location"]), xy(west["location"])) < 25
    # 政府3月三批清单，独立于当前站表。11月改停的人民路按同方向常规站复核。
    march = "2 535 74 74A 502 268 308 14 19 20 46 509 510 529 3511 12 205 219 220 53 40 98".split()
    assert {r["label"] for r in ledger.values() if "marchAdmissions" in r} == {n+"路" for n in march}
    for r in ledger.values():
        for admission in r.get("marchAdmissions", []):
            name, side = admission["name"], admission["bearing"]
            if name == "兰陵路人民路":
                moves = [(did, m) for did in r["directionIds"] for m in dirs[did].get("temporaryCalls", [])
                         if m["sourceId"] == "czgj-1085894"]
                assert len(moves) == (2 if side == "双向" else 1)
                assert all(dirs[d]["stopNames"][m["stopIndex"]] == name for d, m in moves)
                assert all(platforms[dirs[d]["platformIds"][m["stopIndex"]]]["kind"] == "regular" for d, m in moves)
                continue
            sides = {platforms[c["platformId"]]["travelBearing"] for c in r["qualifyingCalls"]
                     if platforms[c["platformId"]]["name"].split("(")[0] == name}
            assert (len(sides) == 2 if side == "双向" else sides == {side}), (r["label"], name, sides)
    print(f"清单与关联通过：{len(routes)} 条、{len(dirs)} 向、{sum(len(d['platformIds']) for d in dirs.values())} 站次、"
          f"{len(platforms)} 个站台；3 月 22 条逐项匹配；已登记 {len(gaps)} 处空坐标、{len(exceptions)} 处轨迹偏差。")
    print("本轮更正通过：3511 路双向保留虹西路牛溪路；40 路南行补入龙江路东海路；68 路站南路兰陵路分侧建档。")


def check_platform_reconciliation(network, scope):
    old = read("network.json", ROOT.parent / network["supersedes"])
    before, after = index(old["platforms"]), index(network["platforms"])
    original_directions, directions = index(old["directions"]), index(network["directions"])
    audit = scope["platformReconciliation"]
    changes = audit["idMap"]
    corrected = {c["oldPlatformId"]: c for c in audit["coordinateCorrections"]}
    assert audit["beforeCount"] == len(before) and audit["afterCount"] == len(after)
    assert set(before) - set(after) == set(changes)
    assert set(changes.values()) <= after.keys()
    assert original_directions.keys() == directions.keys()

    coordinates = [tuple(p["location"]) for p in after.values() if p["location"] is not None]
    assert len(set(coordinates)) == len(coordinates)
    groups = defaultdict(set)
    for pid, platform in before.items():
        correction = corrected.get(pid)
        if correction:
            assert correction["previousLocation"] == platform["location"]
            assert correction["previousSourceId"] == platform["locationSource"]
        new_id = changes.get(pid, pid)
        expected = correction["location"] if correction else platform["location"]
        assert after[new_id]["location"] == expected, pid
        assert expected is not None or new_id == pid
        groups[new_id].add(pid)

    merged = {row["platformId"]: row for row in audit["mergedGroups"]}
    assert set(merged) == {pid for pid, ids in groups.items() if len(ids) > 1}
    for pid, row in merged.items():
        platform = after[pid]
        records = row["previousPlatforms"]
        assert row["location"] == platform["location"]
        assert index(records) == {old_id: before[old_id] for old_id in groups[pid]}
        assert len({record["kind"] for record in records}) == 1
        assert {record["name"] for record in records} == {platform["name"], *platform.get("aliases", [])}
        assert {mid for record in records for mid in record["metroStopIds"]} == set(platform["metroStopIds"])

    for did, old_direction in original_directions.items():
        new_direction = directions[did]
        assert new_direction["platformIds"] == [changes.get(pid, pid) for pid in old_direction["platformIds"]]
        assert new_direction["stopNames"] == old_direction["stopNames"]
        assert new_direction["shape"] == old_direction["shape"]

    triangle, = (p for p in after.values() if p["name"] == "三角场")
    assert triangle["location"] == [119.989345, 31.77832]
    assert set(triangle["boardableRouteIds"]) == {"cz-bus-b2", "cz-bus-h1", "cz-bus-b23"}
    for did in triangle["directionIds"]:
        d = directions[did]
        assert d["stopNames"][d["platformIds"].index(triangle["id"])] == "三角场"
        path = [xy(position) for position in d["shape"]["coordinates"]]
        separation = min(segment_distance(xy(triangle["location"]), a, b) for a, b in zip(path, path[1:]))
        assert separation < 20, (did, separation)
    print(f"站台归并通过：{len(before)} → {len(after)}，{len(merged)} 组，{len(changes)} 个旧 ID 有映射。"
          f"有效坐标无重复，三角场 B2、H1、B23 指向同一站台。")


def check_line19(network):
    routes, dirs, platforms, metro = (index(network[k]) for k in ("routes", "directions", "platforms", "metroStops"))
    stops = [p for p in platforms.values() if p["name"] == "辽河路衡山路" and p["kind"] == "brt"]
    west, east = sorted(stops, key=lambda p: p["location"][0])
    assert west["travelBearing"] == "西行" and east["travelBearing"] == "东行"
    assert 120 < math.dist(xy(west["location"]), xy(east["location"])) < 180
    for did in routes["cz-bus-19"]["directionIds"]:
        d = dirs[did]
        assert (west["id"] in d["platformIds"]) == ("锦海星城" in d["toName"])
        assert east["id"] not in d["platformIds"]
    assert "cz-bus-19" in west["boardableRouteIds"] and "cz-bus-19" not in east["boardableRouteIds"]
    for p in stops:
        assert {"cz-bus-46", "cz-bus-529"} <= set(p["boardableRouteIds"])
        assert any(metro[m]["name"] == "外国语学校" and "cz-metro-1" in metro[m]["lineIds"] for m in p["metroStopIds"])
    print("19 路案例通过：往锦海星城进西行站，返向不进东行站；两座站台均可换 46、529 路和地铁 1 号线外国语学校站。")


if __name__ == "__main__":
    data = read("network.json")
    scope = read("scope.json")
    check_coverage(data, scope)
    check_platform_reconciliation(data, scope)
    check_line19(data)
