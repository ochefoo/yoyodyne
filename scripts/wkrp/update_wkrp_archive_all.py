import json
import os
import re
import urllib.parse

ARCHIVE_DATA_DIR = r"C:\Users\jon\Desktop\WKRP Project\wkrp-music-archive\data"
YT_LINKS_PATH = r"C:\Users\jon\Desktop\WKRP Project\wkrp_yt_links.json"
PLAYLIST_ID = "PLIPe9tOwQguU"

EPISODE_DESCRIPTIONS = {
  "S01E01": "Andy Travis arrives from New Mexico to become program director of struggling Cincinnati station WKRP and persuades general manager Arthur Carlson to flip the format from elevator/easy-listening music to rock and roll.",
  "S01E02": "Angry easy-listening listeners picket WKRP over the format flip while Andy and Johnny Fever navigate station politics and keep the new rock sound on the air.",
  "S01E03": "Newsman Les Nessman climbs onto a narrow exterior ledge outside the station after an on-air dispute and office misunderstandings.",
  "S01E04": "Andy and the staff book a gritty rock band for a live station promotion while dealing with punk/rock attitude and station expectations.",
  "S01E05": "A remote broadcast from Del's Stereo And Sound spirals into chaos when a rival jock ('Bobby Boogie') and robbery/remote complications disrupt the event.",
  "S01E06": "Bailey Quarters steps into the spotlight on the air while Johnny Fever and Venus Flytrap navigate shifting booth dynamics and station promotions.",
  "S01E07": "Mr. Carlson stages a Thanksgiving promotion dropping live turkeys from a helicopter over a shopping center parking lot\u2014with disastrously memorable results.",
  "S01E08": "Station contests and romantic complications test the WKRP crew as Johnny Fever and the staff handle on-air giveaways and personal missteps.",
  "S01E09": "Mama Carlson reviews the station's performance and programming while flashbacks and on-air moments highlight WKRP's rock-and-soul identity.",
  "S01E10": "Les Nessman prepares eagerly for a date with Jennifer Marlowe while the rest of the station reacts to the unlikely pairing.",
  "S01E11": "Andy and Johnny run a high-stakes radio contest where listeners try to identify rapid-fire mystery song snippets for big cash payouts.",
  "S01E12": "Severe weather and a tornado warning put WKRP's emergency broadcast readiness and newsroom teamwork to the test.",
  "S01E13": "A blizzard traps the staff at WKRP while Johnny Fever's future at the station hangs in the balance.",
  "S01E14": "Johnny Fever returns to the station (as 'Heavy Early' before reclaiming his slot) amid payola/programming tensions and booth shakeups.",
  "S01E15": "Les Nessman pining over his estranged/absent Lucille collides with station antics and Johnny Fever's on-air routines.",
  "S01E16": "An abandoned baby left at the station turns the DJ booth and staff into makeshift caregivers during broadcast shifts.",
  "S01E17": "A controversial or awkward local commercial ('Ferriman') forces WKRP to balance ad revenue against on-air standards.",
  "S01E18": "Venus Flytrap's background as Gordon Sims comes into focus as he handles his shift and station relationships.",
  "S01E19": "Relationship drama, Hoyt Axton's guest appearances, and office misunderstandings play out across Jennifer's apartment and the station.",
  "S01E20": "Arthur Carlson's young son ('little Arthur') visits WKRP and causes lively chaos in the general manager's office and booth.",
  "S01E21": "A drunk-driving/sobriety radio promotion challenges Johnny Fever and Venus Flytrap on the air with unexpected results.",
  "S01E22": "Season 1 wraps up with a visiting preacher/moral storyline intersecting with WKRP's rock-and-roll programming and staff dynamics.",
  "S02E01": "Season 2 opens with WKRP chasing ratings and sponsorships ('For Love or Money') as Andy, Carlson, and the DJs adjust to competition.",
  "S02E02": "The two-part season premiere concludes as WKRP's ratings push and money/ad storylines come to a head.",
  "S02E03": "Baseball fever and sports/broadcasting storylines sweep through WKRP's newsroom and promotional plans.",
  "S02E04": "Herb Tarlek sells insurance on the side, prompting Johnny Fever and Venus Flytrap to hide out to avoid his pitches.",
  "S02E05": "Romance and office intrigue center around Jennifer Marlowe as admirers and coworkers react to her personal life.",
  "S02E06": "Arthur Carlson runs for city council, turning WKRP into an unlikely campaign hub with promotional stunts and political humor.",
  "S02E07": "Johnny Fever experiences sudden 'mike fright' on the air and heads to a local bar to clear his head with Venus Flytrap.",
  "S02E08": "Mama Carlson's presence and family/station pressure test Arthur Carlson and Venus Flytrap in the booth and executive suite.",
  "S02E09": "Andy Travis faces frustration and career/programming pressure while a station celebration caps off the episode.",
  "S02E10": "Bailey Quarters gets a bigger on-air/producing opportunity while Johnny Fever and Jennifer Marlowe play out classic booth banter.",
  "S02E11": "Holiday spirit and Christmas plans bring the WKRP staff together around the station and seasonal broadcasts.",
  "S02E12": "A rival/guest radio personality ('Sparky') creates friction and comedy over station style and airtime.",
  "S02E13": "Johnny Fever has an eccentric 'God talks to Johnny' moment that sparks humorous reactions around the station.",
  "S02E14": "Family visitors, subbing in the DJ booth, and bar/jukebox scenes highlight everyday life and clashes at WKRP.",
  "S02E15": "Herb Tarlek's father visits and joins a high-stakes game of liar's poker with Johnny Fever and Venus Flytrap.",
  "S02E16": "Herb Tarlek tries to impress Jennifer Marlowe with smooth talk and singing while office dynamics play out around them.",
  "S02E17": "A visitor named Ivan experiences American culture and WKRP's radio world alongside Venus Flytrap and Bailey Quarters.",
  "S02E18": "Les Nessman gets an unexpected groupie/fan, prompting comical reactions from Les and Johnny Fever.",
  "S02E19": "Concert ticket giveaways and live-music excitement run through WKRP as Johnny Fever and Venus Flytrap host their shifts.",
  "S02E20": "Johnny Fever's daughter Laurie visits/connects with him, revealing a more personal side behind his rock-jock persona.",
  "S02E21": "Controversial/risqu\u00e9 photos ('Filthy Pictures') stir up debate and comedy over taste, publicity, and station policy.",
  "S02E22": "Venus Flytrap considers an outside opportunity with rival station WREQ while weighing his loyalty to WKRP.",
  "S02E23": "WKRP celebrates being named 'Most Improved Station' while Johnny Fever and the staff react to the recognition.",
  "S03E01": "Les Nessman goes up in a small airplane with pilot Buddy to cover a story, turning a routine assignment into a high-altitude broadcast ordeal.",
  "S03E02": "Jennifer Marlowe moves to a new apartment, sparking help, curiosity, and comedy among the WKRP staff.",
  "S03E03": "A television crew ('Real Families') profiles WKRP's staff and office life, leading to candid\u2014and chaotic\u2014interviews.",
  "S03E04": "Hospital and baby-related comedy unfolds as Johnny Fever, Venus Flytrap, and the crew deal with unexpected situations.",
  "S03E05": "A trip to Hotel Oceanview mixes Herb Tarlek's romantic schemes, station moments, and lobby/room comedy.",
  "S03E06": "Role reversal and perspective shifts ('A Mile in My Shoes') push Johnny Fever and Venus Flytrap into unfamiliar territory.",
  "S03E07": "In a WKRP holiday twist on A Christmas Carol, Arthur Carlson experiences flashbacks to WKRP in 1954 and visits from spectral guides.",
  "S03E08": "A heating/cold-snap crisis hits the station ('Baby, It's Cold Inside'), forcing the staff to broadcast through freezing conditions.",
  "S03E09": "A painting brought into the station sparks debate, appraisal curiosity, and banter among Bailey, Andy, Johnny, and Venus.",
  "S03E10": "Daydreams allow Jennifer Marlowe, Les Nessman, and Andy Travis to step into imaginative inner fantasies.",
  "S03E11": "Les Nessman's dramatic self-diagnosis of a rare/exotic ailment ('Frog Story') turns the newsroom into a comedy stage.",
  "S03E12": "Venus Flytrap's personal life and relationships take center stage alongside Mr. Carlson's PSAs and office scenes.",
  "S03E13": "WKRP ties into the 'Gotta Dance' television dance phenomenon with flashy host Rip Tide, clashing with Johnny Fever's rock sensibilities.",
  "S03E14": "Jennifer Marlowe fields relationship and advice questions ('Ask Jennifer'), showcasing her deadpan wisdom.",
  "S03E15": "A campaign to save the historic Flimm building rallies WKRP's staff and on-air voices behind a local preservation cause.",
  "S03E16": "Neighborhood lore ('Secrets of Dayton Heights'), barber-shop scenes, and booth chaos build toward an explosive console moment.",
  "S03E17": "Herb Tarlek lands a big lunch/client opportunity with Charlie Bathgate while sweepstakes excitement ripples through the station.",
  "S03E18": "Wedding plans and a bachelor party bring out classic WKRP camaraderie, music, and comic mishaps.",
  "S03E19": "Post-wedding reception scenes, station jitters, and late-shift alarms keep the staff on their toes.",
  "S03E20": "Money troubles, debt jokes, and vacation ticket payoffs drive the comedy for Johnny Fever and the crew.",
  "S03E21": "A 'clean up radio' push and Dr. Bob Halyers's broadcast/office antics challenge WKRP's edgy on-air style.",
  "S04E01": "An explosive mishap at the transmitter site leaves Johnny Fever and Venus Flytrap stranded together in a tense two-part opener.",
  "S04E02": "Stranded at the transmitter in Part 2, Johnny Fever and Venus Flytrap pass time, troubleshoot, and face the climax of the crisis.",
  "S04E03": "Unionization talk and workplace organizing stir up debates among Les Nessman, Herb Tarlek, the DJs, and management.",
  "S04E04": "Station rumors about Johnny Fever and Bailey Quarters spread through WKRP while substitute DJ Rex Erhardt fills in.",
  "S04E05": "Heart-to-heart moments and booth conversations highlight Venus Flytrap, Johnny Fever, and Bailey Quarters.",
  "S04E06": "Classic comedy timing and cash/money antics play out across the bullpen and studio in 'Who's on First'.",
  "S04E07": "Condo living, mail sorting, and real-estate/commercial humor unfold around Johnny Fever, Venus Flytrap, and Herb Tarlek.",
  "S04E08": "A will and inheritance storyline involving Jennifer Marlowe sparks speculation and antics across the station.",
  "S04E09": "New formats, fresh angles, and station shakeups test WKRP's lineup as Season 4 continues.",
  "S04E10": "An outside broadcast consultant (Norris Breeze) evaluates WKRP, clashing with the station's established habits.",
  "S04E11": "Arthur Carlson's bar/jukebox outings, Venus Flytrap's appointments, and station routines weave together in 'You Can't Go Out of Town Again'.",
  "S04E12": "Johnny Fever and Jennifer Marlowe organize a charity drive, hitting up coworkers for donations with mixed results.",
  "S04E13": "Pills found in the studio spark concern, investigation, and syndication/tape comedy among Andy, Johnny, and Venus.",
  "S04E14": "Changes in station life, record shelving, and interviews highlight transitions for Venus Flytrap, Johnny Fever, and the newsroom.",
  "S04E15": "A broadcasters' dinner-dance and dating-service storyline ('I'll Take Romance') brings out formalwear and awkward comedy.",
  "S04E16": "Suspicion and circumstantial clues around the station keep Johnny Fever and Venus Flytrap trading banter.",
  "S04E17": "A fire scare or emergency storyline tests WKRP's response and office coordination.",
  "S04E18": "Misunderstandings and tall tales ('Dear Liar') ripple through Les Nessman's news desk and Johnny Fever's show.",
  "S04E19": "Flashbacks and station lore trace how Venus Flytrap came to join WKRP and shape its nighttime sound.",
  "S04E20": "Dial-hopping, booth hangouts, and late-night camaraderie bring Johnny Fever, Venus Flytrap, Andy, and Herb together.",
  "S04E21": "Human error, commercials, and on-air blunders take center stage in 'To Err Is Human'.",
  "S04E22": "Season 4 concludes with ambitious dreams and station moments for Venus Flytrap, Les Nessman, and the WKRP crew."
}
ACTOR_BIOS = {
  "Andy Travis": "Gary Sandy (b. Dec 25, 1945, Dayton, OH) studied at Wilmington College and the American Academy of Dramatic Arts, starred on Broadway and in touring musicals (including Saturday Sunday Monday and The Pirates of Penzance), and played Andy Travis across WKRP in Cincinnati (1978\u20131982).",
  "Dr. Johnny Fever": "Howard Hesseman (Feb 27, 1940 \u2013 Jan 29, 2022) came from improvisational comedy (The Committee) and real-world FM radio DJ work before playing Dr. Johnny Fever on WKRP in Cincinnati (1978\u20131982) and Charlie Moore on Head of the Class.",
  "Venus Flytrap": "Tim Reid (b. Dec 19, 1944, Norfolk, VA) began in comedy with 'Tim and Tom' and on The Richard Pryor Show before starring as Venus Flytrap on WKRP in Cincinnati (1978\u20131982), later starring in Simon & Simon, Frank's Place, and Sister, Sister and directing film/TV.",
  "Les Nessman": "Richard Sanders (b. Aug 23, 1940) played Les Nessman on WKRP in Cincinnati (1978\u20131982) and The New WKRP in Cincinnati (1991\u20131993), while also writing episodes for the original series and voicing Bernard Bernoulli in Day of the Tentacle.",
  "Jennifer Marlowe": "Loni Anderson (Aug 5, 1945 \u2013 Aug 3, 2025, St. Paul, MN) earned Emmy and Golden Globe nominations as Jennifer Marlowe on WKRP in Cincinnati (1978\u20131982) and went on to star in series including Partners in Crime, Easy Street, and Nurses.",
  "Arthur Carlson": "Gordon Jump (Apr 1, 1932 \u2013 Sep 22, 2003, Dayton, OH) worked in television broadcasting and theater before playing Arthur 'Big Guy' Carlson on WKRP in Cincinnati (1978\u20131982), later appearing on Growing Pains and Seinfeld and playing the Maytag repairman in commercials.",
  "Herb Tarlek": "Frank Bonner (Feb 28, 1942 \u2013 Jun 16, 2021, Little Rock, AR) played Herb Tarlek across WKRP in Cincinnati (1978\u20131982) and The New WKRP in Cincinnati (1991\u20131993), while also directing episodes of WKRP and numerous other sitcoms.",
  "Bailey Quarters": "Jan Smithers (b. Jul 3, 1949, North Hollywood, CA) worked in modeling and music before winning her signature role as Bailey Quarters on WKRP in Cincinnati (1978\u20131982), followed by guest and recurring television roles including The Love Boat, Hotel, and Murder, She Wrote."
}
SONG_UPDATES = {
  "w001": {
    "album": "Free-for-All",
    "notes": "Iconic format-flip opener in S01E01."
  },
  "w004": {
    "album": "Some Girls",
    "notes": "Plays right before protesters enter the studio in S01E02."
  },
  "w005": {
    "album": "Stranger in Town",
    "notes": "Plays during the booth protest sequence in S01E02."
  },
  "w020": {
    "album": "Animals",
    "notes": "Featured in the Thanksgiving 'Turkey's Away' episode (S01E07)."
  },
  "w044": {
    "album": "Big Hits (High Tide and Green Grass) / Singles",
    "notes": "Notable DVD/syndication replacement after the record stops in S01E13."
  },
  "w113": {
    "album": "Axis: Bold as Love",
    "notes": "Notable DVD music-licensing edit in S02E14 ('A Family Affair')."
  },
  "w167": {
    "notes": "1954 flashback cue in S03E07 ('Bah Humbug'); cover version used on DVD release."
  },
  "w182": {
    "album": "Good Old Boys",
    "notes": "Closing cue in S03E11 ('Frog Story'); cover version used on DVD release."
  },
  "w266": {
    "album": "Abbey Road",
    "notes": "Played in S04E12 ('Jennifer and Johnny's Charity'); cover version used on DVD release."
  },
  "w269": {
    "album": "Barry Manilow Greatest Hits / Single",
    "notes": "Syndicated tape cue in S04E13 ('Pills')."
  },
  "w283": {
    "album": "Winelight",
    "notes": "Alternate DVD opening cue in S04E16 ('Circumstantial Evidence')."
  },
  "w291": {
    "album": "Wavelength",
    "notes": "Played while Johnny breaks records in S04E19; cover version used on DVD release."
  }
}

def norm(s):
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()

def extract_vid(val):
    s = str(val or "").strip()
    if not s:
        return ""
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", s):
        return s
    m = re.search(r"(?:v=|youtu\.be\/|music\.youtube\.com\/watch\?v=|embed\/|shorts\/)([A-Za-z0-9_-]{11})", s)
    return m.group(1) if m else ""

songs_json_path = os.path.join(ARCHIVE_DATA_DIR, "songs.json")
songs_seed_path = os.path.join(ARCHIVE_DATA_DIR, "songs-seed.js")
episodes_json_path = os.path.join(ARCHIVE_DATA_DIR, "episodes.json")
episodes_seed_path = os.path.join(ARCHIVE_DATA_DIR, "episodes-seed.js")

with open(songs_json_path, "r", encoding="utf-8") as f:
    songs = json.load(f)

yt_tracks = []
if os.path.exists(YT_LINKS_PATH):
    with open(YT_LINKS_PATH, "r", encoding="utf-8") as f:
        loaded = json.load(f)
        if isinstance(loaded, list):
            yt_tracks = loaded

for s in songs:
    upd = SONG_UPDATES.get(s.get("song_id"))
    if upd:
        for k, v in upd.items():
            if v:
                s[k] = v
    title = (s.get("title") or "").strip()
    artist = (s.get("artist") or "").strip()
    vid = extract_vid(s.get("yt_video_id") or s.get("yt_music_url"))
    if not vid and yt_tracks and title:
        st, sa = norm(title), norm(artist)
        for t in yt_tracks:
            tt, ta = norm(t.get("title")), norm(t.get("artist"))
            t_ok = (st == tt) or (len(tt) >= 5 and (tt in st or st in tt))
            a_ok = (not ta) or (sa == ta) or (ta in sa) or (sa in ta)
            if t_ok and a_ok:
                cand_vid = extract_vid(t.get("videoId") or t.get("url") or "")
                if cand_vid:
                    vid = cand_vid
                    break
    if vid:
        s["yt_video_id"] = vid
        s["yt_music_url"] = f"https://music.youtube.com/watch?v={vid}&list={PLAYLIST_ID}"
    elif not (s.get("yt_music_url") or "").strip():
        q = f"{artist} {title}".strip() or title or s.get("season_episode", "WKRP")
        s["yt_music_url"] = "https://music.youtube.com/search?q=" + urllib.parse.quote(q)

with open(songs_json_path, "w", encoding="utf-8") as f:
    json.dump(songs, f, indent=2, ensure_ascii=False)
with open(songs_seed_path, "w", encoding="utf-8") as f:
    f.write("window.WKRP_SONGS_SEED = " + json.dumps(songs, indent=2, ensure_ascii=False) + ";\n")

with open(episodes_json_path, "r", encoding="utf-8") as f:
    episodes = json.load(f)

for ep in episodes:
    se = ep.get("season_episode")
    if se in EPISODE_DESCRIPTIONS:
        ep["synopsis"] = EPISODE_DESCRIPTIONS[se]
    cast = ep.get("featured_cast") or []
    actor_lines = [f"{c} — {ACTOR_BIOS[c]}" for c in cast if c in ACTOR_BIOS]
    notes_parts = []
    if actor_lines:
        notes_parts.append("Actor bios: " + " | ".join(actor_lines[:3]))
    if se == "S01E07":
        notes_parts.append("Pop culture & meme lore: Home to 'As God is my witness, I thought turkeys could fly' and Les Nessman's 'Hindenburg' turkey-drop broadcast.")
    elif se == "S01E13":
        notes_parts.append("Pop culture & licensing lore: Features the 'phone cops' bit and notable music/replacement history around 'I'm Moving On'.")
    if notes_parts:
        ep["notes"] = " || ".join(notes_parts)

with open(episodes_json_path, "w", encoding="utf-8") as f:
    json.dump(episodes, f, indent=2, ensure_ascii=False)
with open(episodes_seed_path, "w", encoding="utf-8") as f:
    f.write("window.WKRP_EPISODES_SEED = " + json.dumps(episodes, indent=2, ensure_ascii=False) + ";\n")

print("Updated songs, episodes, actor bios, and pop-culture lore.")
