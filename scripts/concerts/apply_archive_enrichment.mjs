import fs from 'node:fs';
import path from 'node:path';

const DATA_PATH = path.resolve('src/_data/concerts.json');
const BACKUP_PATH = path.resolve('scripts/concerts/output/concerts.pre_enrichment.json');

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
fs.mkdirSync(path.dirname(BACKUP_PATH), { recursive: true });
fs.writeFileSync(BACKUP_PATH, JSON.stringify(data, null, 2) + '\n', 'utf8');

const byId = new Map(data.shows.map(s => [s.id, s]));

function setOpeners(show, openers) {
  show.openers = openers;
  show.openersRaw = openers.join(', ');
}

function upsertOpenerSetlist(show, artist, songs, url) {
  if (!Array.isArray(show.openerSetlists)) show.openerSetlists = [];
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  let existing = show.openerSetlists.find(o => norm(o.artist) === norm(artist));
  if (!existing) {
    existing = { artist, setlistfmUrl: url || '', songs: songs || [] };
    show.openerSetlists.push(existing);
  } else {
    existing.artist = artist;
    if (songs && songs.length > (existing.songs?.length || 0)) {
      existing.songs = songs;
    }
    if (url && !existing.setlistfmUrl) {
      existing.setlistfmUrl = url;
    }
  }
}

function patch(id, fn) {
  const s = byId.get(id);
  if (!s) throw new Error(`Missing show ${id}`);
  fn(s);
}

// ===== ERA 1: 1986–1994 =====
patch('show-001', s => {
  setOpeners(s, ['Jimmy Barnes']);
});

patch('show-002', s => {
  setOpeners(s, ['Tommy Shaw']);
  if (!s.tour) s.tour = 'Hold Your Fire';
  if (!s.setlist || s.setlist.length === 0) {
    s.setlist = [
      'The Big Money',
      'Subdivisions',
      'Limelight',
      'Marathon',
      'Turn the Page',
      'Prime Mover',
      'Manhattan Project',
      'Closer to the Heart',
      'Red Sector A',
      'Force Ten',
      'Time Stand Still',
      'Distant Early Warning',
      'Lock and Key',
      'Mission',
      'Territories',
      'YYZ',
      'The Rhythm Method (Drum Solo / Red Lenses excerpt)',
      'The Spirit of Radio',
      'Tom Sawyer',
      '2112: Part I - Overture / Part II - The Temples of Syrinx',
      'La Villa Strangiato',
      'In the Mood'
    ];
  }
});

patch('show-003', s => {
  setOpeners(s, ['Scorpions', 'Dokken', 'Metallica', 'Kingdom Come']);
  s.festivalLineup = [
    {
      stage: 'Monsters of Rock US Bill (June 18, 1988)',
      artists: ['Van Halen', 'Scorpions', 'Dokken', 'Metallica', 'Kingdom Come']
    }
  ];
});

patch('show-004', s => {
  setOpeners(s, ['Queensrÿche']);
});

patch('show-005', s => {
  setOpeners(s, ['The Black Crowes']);
});

patch('show-007', s => {
  setOpeners(s, ['Tribe After Tribe']);
  upsertOpenerSetlist(
    s,
    'Tribe After Tribe',
    [],
    'https://www.setlist.fm/setlist/tribe-after-tribe/1992/mesa-amphitheatre-mesa-az-7badfe88.html'
  );
});

patch('show-008', s => {
  setOpeners(s, ['Ministry', 'Ice Cube', 'Soundgarden', 'The Jesus and Mary Chain', 'Pearl Jam', 'Lush']);
  s.festivalLineup = [
    {
      stage: 'Main Stage',
      artists: [
        'Red Hot Chili Peppers',
        'Ministry',
        'Ice Cube',
        'Soundgarden',
        'The Jesus and Mary Chain',
        'Pearl Jam',
        'Lush'
      ]
    },
    {
      stage: 'Side Stage & Special',
      artists: [
        'Jim Rose Circus Sideshow',
        'Chalk Circle',
        'B. Strange',
        'Chris Cacavas & Junkyard Love',
        'Chris Cornell & Eddie Vedder (impromptu "Hunger Strike" jam)'
      ]
    }
  ];
});

patch('show-009', s => {
  // Jon's confirmed memory + fnmlive.com / metallipromo.com: both Supersuckers and Babes in Toyland opened
  setOpeners(s, ['Supersuckers', 'Babes in Toyland']);
});

patch('show-010', s => {
  setOpeners(s, ['Masters of Reality', 'Circus of Power']);
  if (!s.tour) s.tour = 'Dirt / Down in Your Hole';
});

// show-011: Keep The Big F as headliner per Jon

patch('show-014', s => {
  // Keep White Zombie + Course of Empire, Prong, Battery Club; clear erroneous Providence RI URL on Prong
  if (Array.isArray(s.openerSetlists)) {
    for (const op of s.openerSetlists) {
      if (op.artist === 'Prong' && /providence-ri/i.test(op.setlistfmUrl || '')) {
        op.setlistfmUrl = '';
      }
    }
  }
});

patch('show-015', s => {
  setOpeners(s, ['Shootyz Groove']);
  if (!s.tour) s.tour = 'Grassroots';
});

// ===== ERA 2: 1995–2000 =====
patch('show-017', s => {
  setOpeners(s, ['Steel Pole Bath Tub']);
});

patch('show-018', s => {
  setOpeners(s, ['DJ Hurricane']);
  if (!s.tour) s.tour = 'Quadraphonic Tour';
});

patch('show-019', s => {
  setOpeners(s, ['Melt-Banana']);
});

patch('show-021', s => {
  if (!s.tour) s.tour = 'Temples of Boom Tour';
});

// show-022: Keep "The Tilt-A-Whirl" joke untouched!

patch('show-023', s => {
  if (!s.tour) s.tour = 'An Evening of Spoken Word';
});

patch('show-024', s => {
  if (!s.tour) s.tour = 'Like Swimming';
});

patch('show-025', s => {
  s.festival = 'H.O.R.D.E. Festival';
  setOpeners(s, ['Neil Young & Crazy Horse', 'Morphine', 'Squirrel Nut Zippers']);
  upsertOpenerSetlist(s, 'Neil Young & Crazy Horse', [
    'Out on the Weekend (Acoustic)',
    'Unknown Legend (Acoustic)',
    'Cripple Creek Ferry (Acoustic)',
    'Buffalo Springfield Again (Acoustic)',
    'Heart of Gold (Acoustic)',
    'Hey Hey, My My (Into the Black)',
    "I'm the Ocean",
    'Hippie Dream',
    'Cortez the Killer',
    'From Hank to Hendrix',
    'Buffalo Springfield Again',
    'Slowpoke',
    'Look Out for My Love',
    'Throw Your Hatred Down',
    'Powderfinger',
    "Rockin' in the Free World"
  ], '');
  s.festivalLineup = [
    {
      stage: 'Main Stage',
      artists: [
        'Neil Young & Crazy Horse',
        'Primus',
        'Big Head Todd and the Monsters',
        'Toad the Wet Sprocket',
        'Squirrel Nut Zippers'
      ]
    },
    {
      stage: 'Second Stage',
      artists: [
        'Morphine',
        'Ben Folds Five',
        'Leftover Salmon',
        'Sky Cries Mary'
      ]
    }
  ];
});

patch('show-026', s => {
  // David Byrne @ Memorial Hall KC was 2001-08-18 on Look Into the Eyeball tour
  s.date = '2001-08-18';
  s.year = '2001';
  s.tour = 'Look Into the Eyeball';
  setOpeners(s, ['Si*Sé']);
  s.notes = 'Updated from approximate 1997 window to verified 2001-08-18 Memorial Hall Kansas City date';
});

patch('show-027', s => {
  // Danny Hoch solo theater piece, not a music festival
  s.festival = '';
  s.tour = 'Evolution of a Homeboy';
});

patch('show-029', s => {
  setOpeners(s, ['Rancid', 'Asian Dub Foundation', 'Money Mark']);
});

patch('show-030', s => {
  if (!s.tour) s.tour = 'Think Tank';
});

patch('show-032', s => {
  setOpeners(s, ['Queens of the Stone Age']);
  if (!s.tour) s.tour = 'Summer 1999 Tour';
});

patch('show-033', s => {
  setOpeners(s, ['BR5-49']);
  if (!s.tour) s.tour = 'The Dirty Boogie Tour';
});

patch('show-034', s => {
  setOpeners(s, ['Maktub']);
  if (!s.tour) s.tour = 'Philadelphonic Tour';
});

patch('show-035', s => {
  setOpeners(s, ['Café Tacvba']);
});

patch('show-036', s => {
  if (!s.tour) s.tour = 'White Pepper Tour';
});

// ===== ERA 3: 2001–2013 =====
patch('show-037', s => {
  if (!s.tour) s.tour = 'Electric Mile Tour';
});

patch('show-038', s => {
  s.venue = 'Missouri Theatre (The Blue Note)';
});

patch('show-039', s => {
  if (!s.tour) s.tour = 'Lucky 7 Tour';
});

patch('show-040', s => {
  setOpeners(s, ['Ben Harper & The Innocent Criminals', 'Kid Koala']);
  if (!s.tour) s.tour = 'On and On Tour';
});

patch('show-041', s => {
  s.festival = 'San Diego Street Scene';
  s.festivalLineup = [
    {
      stage: 'Sunday, Sept 7, 2003 Bill',
      artists: [
        'R.E.M.',
        'Sex Pistols',
        'Bad Religion',
        'Wilco',
        'Dropkick Murphys',
        'Switchfoot',
        'The Presidents of the United States of America',
        'Macy Gray',
        'Nickel Creek',
        'Reverend Horton Heat',
        'The Skatalites',
        'Finch',
        'Burning Spear',
        'Living Legends',
        'Kathleen Edwards',
        'Eek-A-Mouse',
        'Quetzal'
      ]
    }
  ];
});

patch('show-043', s => {
  if (!s.tour) s.tour = 'Feast of Wire Tour';
});

// Split Coachella 2004 (show-044) into back-to-back Day 1 (2004-05-01 Radiohead) & Day 2 (2004-05-02 The Cure)
const coachellaOrig = byId.get('show-044');
if (!coachellaOrig) throw new Error('Missing show-044');
coachellaOrig.date = '2004-05-01';
coachellaOrig.year = '2004';
coachellaOrig.festival = 'Coachella 2004 (Day 1)';
coachellaOrig.headliner = 'Radiohead';
setOpeners(coachellaOrig, []);
coachellaOrig.setlist = [
  'Where Bluebirds Fly [Intro tape]',
  'There There',
  '2 + 2 = 5',
  'Lucky',
  'Myxomatosis',
  'My Iron Lung',
  'Exit Music (For a Film)',
  'The Gloaming',
  'Karma Police',
  'Sail to the Moon',
  'I Might Be Wrong',
  'Sit Down. Stand Up.',
  'No Surprises',
  'The National Anthem',
  'Paranoid Android',
  'Idioteque',
  'Street Spirit (Fade Out)',
  'You and Whose Army?',
  'Planet Telex',
  'Creep',
  'Everything in Its Right Place'
];
coachellaOrig.festivalLineup = [
  {
    stage: 'Saturday, May 1, 2004 (39 Acts)',
    artists: [
      'Radiohead',
      'Pixies',
      'Kraftwerk',
      'Wilco',
      'The (International) Noise Conspiracy',
      'Sparta',
      'Desert Sessions',
      'Laurent Garnier',
      'Hieroglyphics',
      'The Rapture',
      'Stereolab',
      '...And You Will Know Us by the Trail of Dead',
      'Peretz',
      'Death Cab for Cutie',
      'LCD Soundsystem',
      'Living Legends',
      'Sander Kleinenberg',
      'The Black Keys',
      'The Sounds',
      'Howie Day',
      'Junior Senior',
      'Mark Farina',
      'Moving Units',
      'Sahara Hotnights',
      'Electric Six',
      'The Stills',
      'Seb Fontaine',
      '22-20s',
      'Da Lata',
      'Juana Molina',
      'Phantom Planet',
      'Mindless Self Indulgence',
      'Dios',
      'Jem',
      'Q and Not U',
      'stellastarr*',
      'Erase Errata',
      'The Section Quartet',
      'DJ Icon'
    ]
  }
];

const coachellaDay2 = {
  id: 'show-044-day2',
  date: '2004-05-02',
  year: '2004',
  festival: 'Coachella 2004 (Day 2)',
  headliner: 'The Cure',
  openers: [],
  openersRaw: '',
  venue: coachellaOrig.venue,
  cityState: coachellaOrig.cityState,
  city: coachellaOrig.city,
  state: coachellaOrig.state,
  companions: coachellaOrig.companions,
  tour: '',
  setlistfmUrl: '',
  archiveUrl: '',
  songCount: 21,
  archiveCode: '',
  notes: '',
  setlist: [
    'Lost',
    'Fascination Street',
    'A Night Like This',
    'The End of the World',
    'Lovesong',
    'Push',
    'In Between Days',
    'Pictures of You',
    'Lullaby',
    'Before Three',
    'Charlotte Sometimes',
    'Just Like Heaven',
    'From the Edge of the Deep Green Sea',
    'One Hundred Years',
    'The Promise',
    'Close to Me',
    'The Lovecats',
    "Why Can't I Be You?",
    "Boys Don't Cry",
    'Play for Today',
    'A Forest'
  ],
  openerSetlists: [],
  festivalLineup: [
    {
      stage: 'Sunday, May 2, 2004 (33 Acts)',
      artists: [
        'The Cure',
        'The Flaming Lips',
        'Air',
        'Belle & Sebastian',
        'Basement Jaxx',
        'Paul van Dyk',
        'Bright Eyes',
        'Atmosphere',
        'Black Rebel Motorcycle Club',
        'Cursive',
        'Le Tigre',
        'The Crystal Method',
        'Dizzee Rascal',
        'Adam Freeland',
        'Mogwai',
        'Ash',
        '2manydjs',
        'Muse',
        'Sidestepper',
        'Donald Glaude',
        'Antibalas Afrobeat Orchestra',
        'The Thrills',
        'Broken Social Scene',
        'Richard Fearless',
        'The Sleepy Jackson',
        'Ferry Corsten',
        'Prefuse 73',
        '!!! (Chk Chk Chk)',
        'The Cooper Temple Clause',
        'Sage Francis',
        'T. Raumschmiere',
        'The Killers',
        'Home Town Hero'
      ]
    }
  ]
};
data.shows.push(coachellaDay2);

patch('show-045', s => {
  if (!s.tour) s.tour = 'Fall 2004 West Coast Tour';
});

patch('show-046', s => {
  if (!s.tour) s.tour = 'Dub Side of the Moon Tour';
});

patch('show-047', s => {
  if (!s.tour) s.tour = 'In the Reins Tour';
  if (!s.setlistfmUrl) s.setlistfmUrl = 'https://www.setlist.fm/setlist/iron-and-wine-and-calexico/2005/wiltern-theatre-los-angeles-ca-13942951.html';
  if (!s.setlist || s.setlist.length === 0) {
    s.setlist = [
      'Panic Open String',
      'Across the Wire',
      'Not Even Stevie Nicks...',
      'Alone Again Or [Love cover]',
      'All Systems Red',
      'Jesus and Tequila [Minutemen cover] (with Mike Watt)',
      'Güero Canelo'
    ];
  }
  upsertOpenerSetlist(
    s,
    'Iron & Wine',
    [],
    'https://www.setlist.fm/setlist/iron-and-wine/2005/wiltern-theatre-los-angeles-ca-3b845478.html'
  );
});

patch('show-048', s => {
  setOpeners(s, ['Oakley Hall']);
  if (!s.tour) s.tour = 'Garden Ruin Tour';
});

patch('show-049', s => {
  setOpeners(s, ['Kid Koala']);
  if (!s.tour) s.tour = 'The Hard Sell Tour';
});

patch('show-050', s => {
  setOpeners(s, ['White Lies']);
});

patch('show-052', s => {
  setOpeners(s, ['Owen Pallett']);
});

patch('show-054', s => {
  // Single Friday day attended at Kanrocksas 2011
  s.festival = 'Kanrocksas (Day 1)';
  s.festivalLineup = [
    {
      stage: 'Friday, Aug 5, 2011 Bill',
      artists: [
        'Eminem',
        'The Flaming Lips',
        'Ween',
        'Bassnectar',
        'Primus',
        'Kid Cudi',
        'Arctic Monkeys',
        'D12',
        'Bad Meets Evil',
        'Fitz and the Tantrums',
        'The Joy Formidable',
        'Ellie Goulding',
        'Ume'
      ]
    }
  ];
});

patch('show-056', s => {
  setOpeners(s, ["The Spittin' Cobras"]);
});

patch('show-057', s => {
  // Verified via Jon's own Toronto photos (IMG_20130126_*.jpg / VID_20130126_*.mp4)
  s.date = '2013-01-26';
  s.year = '2013';
  s.tour = 'King Animal Tour';
  s.notes = 'Date corrected from 2013-01-23 to Night 2 (2013-01-26) per Toronto photo timestamps';
});

patch('show-058', s => {
  setOpeners(s, ['Zero Boys']);
});

// ===== ERA 4: 2017–2022 =====
patch('show-059', s => {
  if (!s.tour) s.tour = '2017 Spring U.S. Tour';
});

patch('show-060', s => {
  setOpeners(s, ['Jack Irons', 'Irontom']);
});

patch('show-061', s => {
  setOpeners(s, ['Helado Negro']);
  if (!s.tour) s.tour = 'What Now Tour';
});

patch('show-062', s => {
  setOpeners(s, ['Wheatus']);
  if (!s.tour) s.tour = 'Ruby Vroom 25th Anniversary';
  if (!s.setlistfmUrl) s.setlistfmUrl = 'https://www.setlist.fm/setlist/mike-doughty/2019/visulite-theatre-charlotte-nc-3928dff.html';
  upsertOpenerSetlist(
    s,
    'Wheatus',
    [],
    'https://www.setlist.fm/setlist/wheatus/2019/visulite-theatre-charlotte-nc-7bbccabc.html'
  );
});

patch('show-063', s => {
  setOpeners(s, ['Nu Folk Rebel Alliance']);
  if (!s.tour) s.tour = '20th Anniversary';
});

patch('show-065', s => {
  setOpeners(s, ['Sure Sure']);
});

patch('show-066', s => {
  setOpeners(s, ['Brazilian Girls']);
  if (!s.tour) s.tour = 'Babylon Falling';
});

patch('show-067', s => {
  s.city = 'Durham';
  s.state = 'NC';
  s.cityState = 'Durham, NC';
  setOpeners(s, ['Molly Sarlé']);
  if (!s.tour) s.tour = 'WITH';
  if (!s.setlist || s.setlist.length === 0) {
    s.setlist = [
      'Come Down',
      'Wolf',
      'Dress',
      'Die Young',
      'Signal',
      'Dreamy Bruises',
      'PARAD(w/m)E',
      'The Glow',
      'Radio',
      'Uncatena',
      'Slack Jaw',
      'Coffee',
      'H.S.K.T.',
      'Rewind',
      'Play It Right',
      'Sound'
    ];
  }
});

patch('show-068', s => {
  setOpeners(s, ['Big Daddy Kane', 'Lee Fields & The Expressions']);
});

patch('show-069', s => {
  // Real Charlotte date was 2022-03-22 (confirmed by 47 Charlotte GPS photos); remove wrong Seattle Crocodile setlist/URL
  s.date = '2022-03-22';
  s.year = '2022';
  setOpeners(s, ['Oxymorrons', 'Royal & the Serpent']);
  s.tour = 'Death of a Tour';
  s.setlist = [];
  s.setlistfmUrl = '';
  s.notes = 'Date corrected from 2022-03-02 to 2022-03-22 (Charlotte Underground); removed mismatched Seattle setlist';
});

patch('show-070', s => {
  if (!s.tour) s.tour = '2022 Summer Tour';
});

patch('show-071', s => {
  if (!s.tour) s.tour = '2022 Tour';
});

patch('show-072', s => {
  setOpeners(s, ['Ada Lea']);
  if (!s.tour) s.tour = 'El Mirador Tour';
});

// ===== ERA 5: 2023–2026 =====
patch('show-073', s => {
  setOpeners(s, ['Sexbruise?']);
  if (!s.tour) s.tour = "Struttin' Across America";
});

patch('show-074', s => {
  setOpeners(s, ['Willie Wonka', 'Juice Lord', 'Bayo']);
  if (!s.tour) s.tour = 'The Workhorse Tour';
});

patch('show-075', s => {
  setOpeners(s, ['K.Flay', "DE'WAYNE"]);
  // Normalize existing K-Flay openerSetlist and expand with Charlotte review-confirmed tracks
  if (Array.isArray(s.openerSetlists)) {
    const kf = s.openerSetlists.find(o => /k.?flay/i.test(o.artist));
    if (kf) {
      kf.artist = 'K.Flay';
      kf.songs = [
        'The President Has a Sex Tape',
        'Four Letter Words',
        'Shy',
        'Blood in the Cut / Bulls on Parade',
        'Make Me Fade',
        'Raw, Raw',
        'High Enough'
      ];
    } else {
      upsertOpenerSetlist(
        s,
        'K.Flay',
        [
          'The President Has a Sex Tape',
          'Four Letter Words',
          'Shy',
          'Blood in the Cut / Bulls on Parade',
          'Make Me Fade',
          'Raw, Raw',
          'High Enough'
        ],
        'https://www.setlist.fm/setlist/kflay/2023/the-fillmore-charlotte-nc-73acfaa9.html'
      );
    }
  }
});

patch('show-076', s => {
  setOpeners(s, ['GRRL']);
});

patch('show-077', s => {
  setOpeners(s, ['Sum 41', 'Simple Plan']);
  upsertOpenerSetlist(s, 'Sum 41', [
    'Motivation',
    'The Hell Song',
    'In Too Deep',
    'Still Waiting',
    'Fat Lip'
  ], '');
  upsertOpenerSetlist(s, 'Simple Plan', [
    "I'd Do Anything",
    'Perfect'
  ], '');
});

patch('show-078', s => {
  setOpeners(s, ['Franklin Jonas']);
  if (!s.tour) s.tour = 'Kimosabè Tour';
});

patch('show-079', s => {
  // Photo-verified Saint Motel @ The Fillmore Charlotte on 2024-04-15!
  s.headliner = 'Saint Motel';
  setOpeners(s, ['Steinza', 'Loud Music Company']);
  s.tour = 'The Awards Show Tour';
  s.notes = 'Identified via stage photos and Fillmore Charlotte calendar (was listed as tentative Calexico)';
});

patch('show-080', s => {
  setOpeners(s, ['GRIP', 'Futuristic', 'Willie Wonka']);
  if (!s.tour) s.tour = 'The Gallery Tour';
  if (!s.setlistfmUrl) s.setlistfmUrl = 'https://www.setlist.fm/setlist/prof/2024/the-orange-peel-asheville-nc-6ba9d22e.html';
});

patch('show-081', s => {
  setOpeners(s, ['Puzzled Panther', 'Crazy & The Brains']);
  if (!s.tour) s.tour = 'Casa Gogol Tour';
  if (!s.setlistfmUrl) s.setlistfmUrl = 'https://www.setlist.fm/setlist/gogol-bordello/2024/the-orange-peel-asheville-nc-6b560a92.html';
});

patch('show-082', s => {
  setOpeners(s, ['Bad Nerves']);
});

patch('show-083', s => {
  setOpeners(s, ['Confidence Man', 'Carola']);
});

patch('show-084', s => {
  if (!s.tour) s.tour = 'All In Tour';
  if (!s.setlistfmUrl) s.setlistfmUrl = 'https://www.setlist.fm/setlist/marc-maron/2025/the-orange-peel-asheville-nc-7b560a30.html';
});

patch('show-085', s => {
  setOpeners(s, ['Kate Peytavin']);
});

patch('show-086', s => {
  setOpeners(s, ['Snotty Nose Rez Kids', 'Reeves Junya', 'Willie Wonka']);
  if (!s.tour) s.tour = 'Dirty Work';
  if (!s.setlistfmUrl) s.setlistfmUrl = 'https://www.setlist.fm/setlist/prof/2025/the-orange-peel-asheville-nc-1343f535.html';
});

patch('show-087', s => {
  setOpeners(s, ['Black Lips']);
  upsertOpenerSetlist(s, 'Black Lips', [
    'Slime and Oxygen',
    'Modern Art',
    'Raw Meat',
    'Holding Me Holding You',
    'Zulu Saints',
    'Kassandra',
    'Get It on Time',
    'Hooker Jon',
    'Dirty Hands',
    'Tongue Tied',
    'Angola Rodeo',
    'Gentleman'
  ], '');
});

patch('show-088', s => {
  setOpeners(s, ['The Chats']);
  upsertOpenerSetlist(s, 'The Chats', [
    'The Price of Smokes',
    'Expiration Date',
    'Smoko',
    'Pub Feed'
  ], '');
});

patch('show-089', s => {
  if (!s.tour) s.tour = 'North American Tour 2026';
  upsertOpenerSetlist(
    s,
    'Victoryland',
    [],
    'https://www.setlist.fm/setlist/victoryland/2026/hellbender-by-the-orange-peel-asheville-nc-13f5d5d1.html'
  );
});

patch('show-090', s => {
  s.headliner = 'Deltron 3030';
  // Kid Koala is a core trio member, not an opener
  setOpeners(s, []);
  if (!s.tour) s.tour = 'The Mountain Tour';
  if (!s.setlistfmUrl) s.setlistfmUrl = 'https://www.setlist.fm/setlist/deltron-3030/2026/the-orange-peel-asheville-nc-4b72731a.html';
  if (!s.setlist || s.setlist.length === 0) {
    s.setlist = ['3030', 'Things You Can Do', 'Positive Contact'];
  }
});

patch('show-091', s => {
  setOpeners(s, ['Tanner York']);
});

patch('show-092', s => {
  setOpeners(s, ['Sana Sana']);
  if (!s.tour) s.tour = 'Golden Wolf Tour';
  if (!s.setlistfmUrl) s.setlistfmUrl = 'https://www.setlist.fm/setlist/dope-lemon/2026/the-orange-peel-asheville-nc-2b71a0c2.html';
});

// ===== SORT CHRONOLOGICALLY & RENUMBER =====
const indexed = data.shows.map((s, idx) => ({ s, idx }));
indexed.sort((a, b) => {
  const dc = String(a.s.date || '').localeCompare(String(b.s.date || ''));
  return dc !== 0 ? dc : a.idx - b.idx;
});

data.shows = indexed.map(({ s }, i) => {
  const num = String(i + 1).padStart(3, '0');
  s.id = `show-${num}`;
  s.archiveCode = `S${num}`;
  s.year = String(s.date || '').slice(0, 4);
  s.openers = Array.isArray(s.openers) ? s.openers : [];
  s.openersRaw = s.openers.join(', ');
  s.setlist = Array.isArray(s.setlist) ? s.setlist : [];
  s.songCount = s.setlist.length;
  if (Array.isArray(s.festivalLineup) && s.festivalLineup.length > 0) {
    s.festivalLineupRaw = s.festivalLineup
      .flatMap(g => g.artists || [])
      .join(' ');
  } else {
    delete s.festivalLineup;
    delete s.festivalLineupRaw;
  }
  return s;
});

// ===== RECOMPUTE COUNTS & FACETS =====
const shows = data.shows;
const years = [...new Set(shows.map(s => s.year).filter(Boolean))].sort();
const headliners = [...new Set(shows.map(s => s.headliner).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const venues = [...new Set(shows.map(s => s.venue).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const cities = [...new Set(shows.map(s => s.cityState).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const festivals = [...new Set(shows.map(s => s.festival).filter(Boolean))].sort((a, b) => a.localeCompare(b));

let totalPhotos = 0;
let totalVideos = 0;
let showsWithMedia = 0;
for (const s of shows) {
  const p = s.media?.photos?.length || 0;
  const v = s.media?.videos?.length || 0;
  totalPhotos += p;
  totalVideos += v;
  if (p > 0 || v > 0) showsWithMedia++;
}

const showsWithOpenerSetlists = shows.filter(s =>
  Array.isArray(s.openerSetlists) && s.openerSetlists.some(o => (o.songs?.length || 0) > 0)
).length;

const totalLoggedSongs = shows.reduce((acc, s) => {
  const h = s.setlist?.length || 0;
  const o = (s.openerSetlists || []).reduce((oa, op) => oa + (op.songs?.length || 0), 0);
  return acc + h + o;
}, 0);

data.counts = {
  totalShows: shows.length,
  yearsCount: years.length,
  firstYear: years[0] || '',
  lastYear: years[years.length - 1] || '',
  uniqueHeadliners: headliners.length,
  uniqueVenues: venues.length,
  uniqueCities: cities.length,
  festivalShows: shows.filter(s => Boolean(s.festival)).length,
  withSetlistfm: shows.filter(s => Boolean(s.setlistfmUrl)).length,
  withArchiveOrg: shows.filter(s => Boolean(s.archiveUrl)).length,
  withSongCounts: shows.filter(s => (s.setlist?.length || 0) > 0).length,
  totalLoggedSongs,
  showsWithSetlists: shows.filter(s => (s.setlist?.length || 0) > 0).length,
  showsWithOpenerSetlists,
  showsWithNotes: shows.filter(s => Boolean(s.notes || s.memory)).length,
  unverifiedTbdShows: Array.isArray(data.unverifiedShows) ? data.unverifiedShows.length : 0,
  showsWithMedia,
  totalPhotos,
  totalVideos
};

data.facets = {
  years,
  headliners,
  venues,
  cities,
  festivals
};

fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2) + '\n', 'utf8');

console.log('Enrichment complete! New counts:');
console.log(JSON.stringify(data.counts, null, 2));
console.log('Festival shows:');
for (const s of shows.filter(x => x.festival)) {
  const lineCnt = (s.festivalLineup || []).reduce((a, g) => a + g.artists.length, 0);
  console.log(`  ${s.id} ${s.date} | ${s.festival} | ${s.headliner} | songs=${s.songCount} | lineupArtists=${lineCnt}`);
}
console.log('Key moved/updated shows:');
for (const s of shows.filter(x => ['David Byrne', 'Saint Motel', 'Soundgarden', 'Grandson', 'Deltron 3030', 'Radiohead', 'The Cure'].includes(x.headliner))) {
  console.log(`  ${s.id} ${s.date} | ${s.headliner} @ ${s.venue} (${s.cityState}) | openers=[${s.openers.join(', ')}] | songs=${s.songCount} | media=${(s.media?.photos?.length||0)}p/${(s.media?.videos?.length||0)}v`);
}
