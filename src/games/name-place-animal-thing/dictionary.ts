import type { BotLevel, Rng } from '../types';

export type CategoryId = 'name' | 'place' | 'animal' | 'thing' | 'food' | 'movie' | 'color';

export const CLASSIC_CATEGORIES: CategoryId[] = ['name', 'place', 'animal', 'thing'];
export const EXTENDED_CATEGORIES: CategoryId[] = ['name', 'place', 'animal', 'thing', 'food', 'movie', 'color'];

export const CATEGORY_LABELS: Record<CategoryId, string> = {
  name: 'Name',
  place: 'Place',
  animal: 'Animal',
  thing: 'Thing',
  food: 'Food',
  movie: 'Movie',
  color: 'Colour',
};

export function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function checkFirstLetter(word: string, letter: string): boolean {
  const nw = normalizeWord(word);
  const nl = normalizeWord(letter);
  return nw.length > 0 && nl.length > 0 && nw.startsWith(nl);
}

// In each list, words earlier in the list are generally common; words later are uncommon/creative.
export const RAW_DICTIONARY: Record<CategoryId, string[]> = {
  name: [
    // A
    'Alice', 'Adam', 'Anna', 'Alex', 'Amir', 'Aria', 'Aaron', 'Asha', 'Arthur', 'Amelia', 'Astrid', 'August',
    // B
    'Ben', 'Bella', 'Brian', 'Brooke', 'Boris', 'Bianca', 'Brandon', 'Bhavna', 'Barnaby', 'Beatrix', 'Balthazar',
    // C
    'Charlie', 'Chloe', 'Chris', 'Clara', 'Caleb', 'Cynthia', 'Carlos', 'Chioma', 'Casper', 'Clementine', 'Cedric',
    // D
    'David', 'Diana', 'Daniel', 'Daisy', 'Dylan', 'Daphne', 'Darius', 'Deepa', 'Dominic', 'Desdemona', 'Dmitri',
    // E
    'Emma', 'Ethan', 'Eva', 'Edward', 'Elena', 'Elijah', 'Esther', 'Ezekiel', 'Evangeline', 'Eleni',
    // F
    'Felix', 'Fiona', 'Frank', 'Faith', 'Farhan', 'Freya', 'Fabian', 'Fatima', 'Finnegan', 'Florence',
    // G
    'Grace', 'George', 'Gina', 'Gabriel', 'Gloria', 'Gaurav', 'Gemma', 'Gideon', 'Genevieve', 'Guillermo',
    // H
    'Harry', 'Hannah', 'Henry', 'Harper', 'Hassan', 'Helena', 'Hector', 'Haruto', 'Hezekiah', 'Hermione',
    // I
    'Ivy', 'Ian', 'Isla', 'Isaac', 'Iris', 'Imran', 'Ingrid', 'Ignacio', 'Iphigenia', 'Isolde',
    // J
    'Jack', 'Julia', 'James', 'Jasmine', 'John', 'Joy', 'Javier', 'Jun', 'Jasper', 'Jocelyn', 'Jeremiah',
    // K
    'Kate', 'Kevin', 'Kira', 'Kyle', 'Kavita', 'Kai', 'Kendra', 'Kenji', 'Klaus', 'Kalliope',
    // L
    'Leo', 'Lucy', 'Lucas', 'Lily', 'Liam', 'Luna', 'Lars', 'Leila', 'Lawrence', 'Lysander', 'Lavinia',
    // M
    'Max', 'Maya', 'Michael', 'Mia', 'Marcus', 'Meera', 'Mateo', 'Min-jun', 'Magnus', 'Mirabella', 'Montgomery',
    // N
    'Noah', 'Nina', 'Nathan', 'Nora', 'Neil', 'Nadia', 'Nikhil', 'Naomi', 'Neville', 'Nicolette',
    // O
    'Oliver', 'Olivia', 'Oscar', 'Ophelia', 'Omar', 'Octavia', 'Otto', 'Oluwaseun', 'Orion', 'Ozymandias',
    // P
    'Peter', 'Penny', 'Paul', 'Phoebe', 'Patrick', 'Priya', 'Philip', 'Paloma', 'Percival', 'Penelope',
    // Q
    'Quinn', 'Quincy', 'Queenie', 'Quinton', 'Quill', 'Quintus',
    // R
    'Ruby', 'Ryan', 'Rose', 'Robert', 'Rachel', 'Rahul', 'Rafael', 'Rhea', 'Roderick', 'Rowena', 'Raphael',
    // S
    'Sam', 'Sara', 'Simon', 'Sophie', 'Sean', 'Sana', 'Sanjay', 'Stella', 'Sebastian', 'Seraphina', 'Soren',
    // T
    'Tom', 'Tara', 'Toby', 'Tessa', 'Theo', 'Tanvi', 'Thiago', 'Thalia', 'Theodore', 'Tabitha', 'Tariq',
    // U
    'Uma', 'Uri', 'Ursula', 'Umar', 'Ulrich', 'Ulysses', 'Undine',
    // V
    'Victor', 'Victoria', 'Vera', 'Vincent', 'Vikram', 'Valerie', 'Vito', 'Valentina', 'Vesper',
    // W
    'Will', 'Wendy', 'Walter', 'Willow', 'Winston', 'Wren', 'Wyatt', 'Wilhelmina', 'Wolfgang',
    // X
    'Xavier', 'Xander', 'Xenia', 'Xia', 'Xiomara', 'Xanthe',
    // Y
    'Yusuf', 'Yasmin', 'Yuki', 'Yosef', 'Yara', 'Yvaine', 'Yannick',
    // Z
    'Zoe', 'Zach', 'Zara', 'Zane', 'Zayd', 'Zelda', 'Zephyr', 'Zenobia',
  ],
  place: [
    // A
    'Amsterdam', 'Athens', 'Argentina', 'Australia', 'Africa', 'Austin', 'Antarctica', 'Alps', 'Auckland', 'Amazon', 'Anchorage', 'Andorra',
    // B
    'Berlin', 'Boston', 'Brazil', 'Beijing', 'Bangkok', 'Brussels', 'Barcelona', 'Bermuda', 'Bogota', 'Budapest', 'Bratislava', 'Baku',
    // C
    'Cairo', 'Canada', 'Chicago', 'Chile', 'China', 'Copenhagen', 'Colombia', 'Cuba', 'Cambridge', 'Casablanca', 'Cusco', 'Curacao',
    // D
    'Dublin', 'Dallas', 'Denmark', 'Delhi', 'Dubai', 'Denver', 'Detroit', 'Doha', 'Durban', 'Dubrovnik', 'Dakar', 'Djibouti',
    // E
    'Egypt', 'Edinburgh', 'England', 'Ecuador', 'Ethiopia', 'Europe', 'El Salvador', 'Estonia', 'Everest', 'Eindhoven',
    // F
    'France', 'Frankfurt', 'Finland', 'Fiji', 'Florence', 'Florida', 'Fukuoka', 'Freiburg', 'Faroe Islands',
    // G
    'Germany', 'Greece', 'Geneva', 'Ghana', 'Greenland', 'Guatemala', 'Glasgow', 'Genoa', 'Galapagos', 'Gibraltar', 'Grenada',
    // H
    'Havana', 'Helsinki', 'Houston', 'Hungary', 'Hong Kong', 'Hawaii', 'Hanoi', 'Hamburg', 'Hobart', 'Harare',
    // I
    'India', 'Italy', 'Iceland', 'Indonesia', 'Ireland', 'Iran', 'Istanbul', 'Ibiza', 'Innsbruck', 'Islamabad', 'Ithaca',
    // J
    'Japan', 'Jamaica', 'Jerusalem', 'Jordan', 'Jakarta', 'Johannesburg', 'Juneau', 'Jodhpur', 'Jura',
    // K
    'Kenya', 'Kyoto', 'Kuwait', 'Kathmandu', 'Kigali', 'Kingston', 'Krakow', 'Kolkata', 'Kuala Lumpur', 'Kilimanjaro',
    // L
    'London', 'Lisbon', 'Lima', 'Lebanon', 'Los Angeles', 'Lyon', 'Luxembourg', 'Lagos', 'Liverpool', 'La Paz', 'Ljubljana',
    // M
    'Madrid', 'Mexico', 'Miami', 'Milan', 'Moscow', 'Munich', 'Morocco', 'Melbourne', 'Manila', 'Montreal', 'Madagascar', 'Montevideo',
    // N
    'New York', 'Norway', 'Nepal', 'Nairobi', 'Nigeria', 'New Zealand', 'Naples', 'Nice', 'Nagoya', 'Nassau', 'Namibia',
    // O
    'Oslo', 'Orlando', 'Ottawa', 'Oman', 'Oxford', 'Osaka', 'Oporto', 'Oaxaca', 'Odessa',
    // P
    'Paris', 'Peru', 'Poland', 'Portugal', 'Prague', 'Philippines', 'Phoenix', 'Panama', 'Perth', 'Pisa', 'Palermo', 'Pyongyang',
    // Q
    'Qatar', 'Quebec', 'Quito', 'Queensland', 'Quimper', 'Qingdao',
    // R
    'Rome', 'Rio de Janeiro', 'Russia', 'Romania', 'Riyadh', 'Rotterdam', 'Reykjavik', 'Rabat', 'Riga', 'Reno',
    // S
    'Sydney', 'Spain', 'Singapore', 'Seoul', 'Sweden', 'Switzerland', 'Seattle', 'Stockholm', 'Santiago', 'San Francisco', 'Sarajevo', 'Stuttgart',
    // T
    'Tokyo', 'Toronto', 'Thailand', 'Turkey', 'Texas', 'Tunisia', 'Taipei', 'Tanzania', 'Tashkent', 'Tromso', 'Timbuktu',
    // U
    'Uganda', 'Ukraine', 'Uruguay', 'Utah', 'Ushuaia', 'Utrecht', 'Ulaanbaatar',
    // V
    'Vienna', 'Venice', 'Vietnam', 'Vancouver', 'Valencia', 'Vatican', 'Valparaiso', 'Verona', 'Vilnius', 'Vladivostok',
    // W
    'Washington', 'Warsaw', 'Wales', 'Wellington', 'Wien', 'Wuhan', 'Windhoek', 'Wroclaw',
    // X
    'Xian', 'Xinjiang', 'Xiamen', 'Xalapa', 'Xizang',
    // Y
    'York', 'Yemen', 'Yokohama', 'Yangon', 'Yerevan', 'Yellowstone',
    // Z
    'Zurich', 'Zimbabwe', 'Zambia', 'Zagreb', 'Zanzibar', 'Zaragoza',
  ],
  animal: [
    // A
    'Ant', 'Alligator', 'Antelope', 'Ape', 'Armadillo', 'Albatross', 'Anaconda', 'Alpaca', 'Axolotl', 'Anteater', 'Aardvark',
    // B
    'Bear', 'Bat', 'Beaver', 'Bee', 'Buffalo', 'Badger', 'Baboon', 'Boar', 'Bison', 'Barracuda', 'Blowfish',
    // C
    'Cat', 'Cow', 'Camel', 'Cheetah', 'Chimpanzee', 'Crab', 'Crocodile', 'Cobra', 'Chameleon', 'Cougar', 'Cockatoo',
    // D
    'Dog', 'Deer', 'Duck', 'Dolphin', 'Donkey', 'Dragonfly', 'Dingo', 'Dove', 'Dormouse', 'Dugong',
    // E
    'Elephant', 'Eagle', 'Eel', 'Emu', 'Elk', 'Earthworm', 'Echidna', 'Egret', 'Ermine',
    // F
    'Fox', 'Frog', 'Fish', 'Flamingo', 'Falcon', 'Ferret', 'Firefly', 'Finch', 'Flounder',
    // G
    'Giraffe', 'Goat', 'Gorilla', 'Goose', 'Goldfish', 'Grasshopper', 'Gecko', 'Gull', 'Gazelle', 'Gila monster',
    // H
    'Horse', 'Hippo', 'Hyena', 'Hamster', 'Hawk', 'Hedgehog', 'Hare', 'Heron', 'Hummingbird', 'Hornbill',
    // I
    'Iguana', 'Impala', 'Insect', 'Ibex', 'Ibis', 'Isopod', 'Indri',
    // J
    'Jaguar', 'Jellyfish', 'Jackal', 'Jay', 'Jerboa', 'Jackrabbit',
    // K
    'Kangaroo', 'Koala', 'Kingfisher', 'Kiwi', 'Kitten', 'Komodo dragon', 'Krill', 'Kinkajou',
    // L
    'Lion', 'Leopard', 'Llama', 'Lizard', 'Lobster', 'Lemur', 'Lynx', 'Ladybug', 'Leech', 'Loris',
    // M
    'Monkey', 'Mouse', 'Moose', 'Moth', 'Mole', 'Marmot', 'Meerkat', 'Mongoose', 'Manatee', 'Mandrill', 'Mantis',
    // N
    'Newt', 'Nightingale', 'Narwhal', 'Numbat', 'Nutria', 'Nautilus',
    // O
    'Owl', 'Octopus', 'Ostrich', 'Otter', 'Ox', 'Opossum', 'Ocelot', 'Orangutan', 'Orca', 'Oryx',
    // P
    'Penguin', 'Panda', 'Pig', 'Parrot', 'Panther', 'Pigeon', 'Porcupine', 'Pelican', 'Peacock', 'Platypus', 'Pangolin',
    // Q
    'Quail', 'Quokka', 'Quagga', 'Queen bee', 'Quetzal',
    // R
    'Rabbit', 'Rat', 'Rhino', 'Raccoon', 'Raven', 'Reindeer', 'Robin', 'Rattlesnake', 'Rooster',
    // S
    'Snake', 'Sheep', 'Shark', 'Spider', 'Squirrel', 'Swan', 'Seal', 'Sloth', 'Seahorse', 'Starfish', 'Salamander',
    // T
    'Tiger', 'Turtle', 'Toad', 'Turkey', 'Tuna', 'Toucan', 'Tarantula', 'Tapir', 'Termite', 'Tarsier',
    // U
    'Urchin', 'Urial', 'Umbrellabird', 'Uguisu',
    // V
    'Vulture', 'Viper', 'Vicuna', 'Vole', 'Vervet',
    // W
    'Wolf', 'Whale', 'Walrus', 'Wasp', 'Wombat', 'Woodpecker', 'Worm', 'Weasel', 'Wolverine',
    // X
    'Xenops', 'Xerus', 'X-ray tetra',
    // Y
    'Yak', 'Yellowjacket', 'Yorkie', 'Yabby',
    // Z
    'Zebra', 'Zebu', 'Zorilla', 'Zander',
  ],
  thing: [
    // A
    'Apple', 'Airplane', 'Anchor', 'Arrow', 'Axe', 'Alarm', 'Album', 'Apron', 'Abacus', 'Anvil', 'Accordion',
    // B
    'Book', 'Ball', 'Bottle', 'Box', 'Bicycle', 'Bell', 'Bucket', 'Belt', 'Button', 'Bridge', 'Backpack', 'Binoculars',
    // C
    'Clock', 'Chair', 'Car', 'Camera', 'Cup', 'Coin', 'Candle', 'Comb', 'Cushion', 'Compass', 'Chalk', 'Cradle',
    // D
    'Door', 'Desk', 'Drum', 'Dice', 'Dress', 'Doll', 'Diary', 'Drill', 'Dart', 'Domino', 'Dagger',
    // E
    'Eraser', 'Envelope', 'Engine', 'Earring', 'Easel', 'Eyeglasses', 'Extension cord', 'Espresso machine',
    // F
    'Fork', 'Fan', 'Flag', 'Flute', 'Flashlight', 'Frame', 'Feather', 'Frying pan', 'Fountain', 'Fossil',
    // G
    'Guitar', 'Glass', 'Glove', 'Gun', 'Globe', 'Gate', 'Goggles', 'Glue', 'Garland', 'Gramophone',
    // H
    'Hat', 'Hammer', 'Helmet', 'Hook', 'Hose', 'Hairbrush', 'Hourglass', 'Harp', 'Harmonica', 'Handcuffs',
    // I
    'Iron', 'Ink', 'Ice cube', 'Island', 'Instrument', 'Igloo', 'Incense', 'Inhaler',
    // J
    'Jar', 'Jacket', 'Jug', 'Jewel', 'Jigsaw', 'Journal', 'Joystick', 'Javelin',
    // K
    'Key', 'Knife', 'Kite', 'Kettle', 'Keyboard', 'Kazoo', 'Knot', 'Kiln', 'Kaleidoscope',
    // L
    'Lamp', 'Lock', 'Ladder', 'Leaf', 'Letter', 'Locket', 'Lid', 'Lantern', 'Laser', 'Loom', 'Luggage',
    // M
    'Mirror', 'Map', 'Magnet', 'Mug', 'Mask', 'Medal', 'Microphone', 'Microscope', 'Mitten', 'Monocle', 'Mortar',
    // N
    'Needle', 'Notebook', 'Nut', 'Nail', 'Necklace', 'Net', 'Newspaper', 'Nest', 'Napkin', 'Nozzle',
    // O
    'Oven', 'Oil', 'Onion', 'Oar', 'Origami', 'Ornament', 'Ottoman', 'Oboe', 'Oscilloscope',
    // P
    'Pen', 'Pencil', 'Paper', 'Plate', 'Phone', 'Pillow', 'Painting', 'Pocket', 'Pot', 'Parachute', 'Protractor',
    // Q
    'Quill', 'Quilt', 'Quarter', 'Quartz', 'Quiver',
    // R
    'Ruler', 'Ring', 'Rope', 'Radio', 'Robot', 'Rock', 'Racket', 'Ribbon', 'Razor', 'Resistor',
    // S
    'Scissors', 'Spoon', 'Shoe', 'Soap', 'Sock', 'Sword', 'Shirt', 'Stamp', 'Stapler', 'Screwdriver', 'Stethoscope',
    // T
    'Table', 'Towel', 'Toothbrush', 'Telephone', 'Toy', 'Ticket', 'Tent', 'Telescope', 'Trumpet', 'Thermometer', 'Toaster',
    // U
    'Umbrella', 'Uniform', 'Urn', 'Ukulele', 'Utensil', 'USB stick',
    // V
    'Vase', 'Violin', 'Vest', 'Van', 'Valve', 'Vessel', 'Video tape', 'Velcro',
    // W
    'Watch', 'Wheel', 'Window', 'Whistle', 'Wallet', 'Wire', 'Wrench', 'Wagon', 'Watermelon', 'Windmill',
    // X
    'Xylophone', 'X-ray', 'Xerox machine',
    // Y
    'Yo-yo', 'Yarn', 'Yacht', 'Yoke',
    // Z
    'Zipper', 'Zither', 'Zeppelin', 'Zinc',
  ],
  food: [
    // A
    'Apple', 'Avocado', 'Almond', 'Apricot', 'Asparagus', 'Artichoke', 'Aubergine',
    // B
    'Banana', 'Bread', 'Burger', 'Broccoli', 'Butter', 'Bacon', 'Bagel', 'Blueberry', 'Bean', 'Biscuit',
    // C
    'Cake', 'Cheese', 'Carrot', 'Chocolate', 'Chicken', 'Cherry', 'Corn', 'Cookie', 'Cucumber', 'Cabbage',
    // D
    'Donut', 'Dumpling', 'Duck', 'Date', 'Dough', 'Dill', 'Dragonfruit',
    // E
    'Egg', 'Eggplant', 'Eclair', 'Edamame', 'Empanada', 'Endive', 'Escargot',
    // F
    'Fish', 'Fries', 'Fig', 'Fudge', 'Falafel', 'Fondue', 'Flatbread',
    // G
    'Grape', 'Garlic', 'Guava', 'Ginger', 'Granola', 'Gnocchi', 'Gelato', 'Grapefruit',
    // H
    'Honey', 'Ham', 'Hamburger', 'Hot dog', 'Hummus', 'Hazelnut', 'Halibut',
    // I
    'Ice cream', 'Icing', 'Iceberg lettuce', 'Irish stew',
    // J
    'Jam', 'Jelly', 'Juice', 'Jalapeno', 'Jerky', 'Jambalaya',
    // K
    'Kiwi', 'Ketchup', 'Kale', 'Kebab', 'Kimchi', 'Kumquat',
    // L
    'Lemon', 'Lime', 'Lettuce', 'Lasagna', 'Lobster', 'Lentil', 'Lychee', 'Lamb',
    // M
    'Mango', 'Milk', 'Mushroom', 'Meatball', 'Muffin', 'Melon', 'Macaroni', 'Mustard', 'Mint',
    // N
    'Noodle', 'Nut', 'Nachos', 'Nutella', 'Nectarine', 'Nougat',
    // O
    'Orange', 'Onion', 'Olive', 'Omelette', 'Oatmeal', 'Oyster', 'Oregano',
    // P
    'Pizza', 'Pasta', 'Potato', 'Peach', 'Pear', 'Pancake', 'Peanut', 'Pineapple', 'Pepper', 'Pie', 'Plum',
    // Q
    'Quiche', 'Quinoa', 'Quesadilla', 'Quince',
    // R
    'Rice', 'Radish', 'Raspberry', 'Ramen', 'Ravioli', 'Ribs', 'Raisin', 'Roast',
    // S
    'Salad', 'Soup', 'Steak', 'Sandwich', 'Strawberry', 'Spaghetti', 'Sausage', 'Salmon', 'Sushi', 'Spinach',
    // T
    'Tomato', 'Toast', 'Taco', 'Turkey', 'Tofu', 'Tangerine', 'Tart', 'Tuna', 'Turnip',
    // U
    'Udon', 'Upside-down cake', 'Ugali',
    // V
    'Vanilla', 'Vinegar', 'Veal', 'Vegetable soup',
    // W
    'Waffle', 'Walnut', 'Watermelon', 'Wheat', 'Wasabi',
    // X
    'Xigua', 'Xiao long bao', 'Xacuti',
    // Y
    'Yogurt', 'Yam', 'Yolk', 'Yorkshire pudding',
    // Z
    'Zucchini', 'Ziti', 'Zabaglione',
  ],
  movie: [
    // A
    'Aladdin', 'Avatar', 'Alien', 'Avengers', 'Amelie', 'Aquaman', 'Arrival',
    // B
    'Batman', 'Brave', 'Barbie', 'Bambi', 'Beetlejuice', 'Blade Runner', 'Braveheart',
    // C
    'Cars', 'Cinderella', 'Casablanca', 'Coco', 'Coraline', 'Gladiator', 'Chinatown',
    // D
    'Dumbo', 'Dune', 'Dracula', 'Django', 'Despicable Me', 'Die Hard', 'Doctor Strange',
    // E
    'Elf', 'Encanto', 'ET', 'Enola Holmes', 'Everest', 'Ex Machina',
    // F
    'Frozen', 'Finding Nemo', 'Fantasia', 'Fight Club', 'Forrest Gump', 'Footloose',
    // G
    'Gladiator', 'Ghostbusters', 'Godfather', 'Goodfellas', 'Gravity', 'Grease',
    // H
    'Hercules', 'Harry Potter', 'Home Alone', 'Halloween', 'Hugo', 'Hulk',
    // I
    'Inception', 'Interstellar', 'Iron Man', 'Inside Out', 'Ice Age', 'Indiana Jones',
    // J
    'Jaws', 'Jumanji', 'Joker', 'Jurassic Park', 'Jungle Book',
    // K
    'Kung Fu Panda', 'King Kong', 'Karate Kid', 'Kill Bill', 'Klaus',
    // L
    'Lion King', 'Lego Movie', 'Luca', 'La La Land', 'Logan', 'Lord of the Rings',
    // M
    'Moana', 'Mulan', 'Matrix', 'Madagascar', 'Men in Black', 'Minions', 'Mary Poppins',
    // N
    'Nemo', 'Notting Hill', 'Nightmare Before Christmas', 'Noah', 'Newsies',
    // O
    'Onward', 'Oppenheimer', 'Oliver', 'Oblivion', 'Oldboy',
    // P
    'Pinocchio', 'Peter Pan', 'Pocahontas', 'Parasite', 'Paddington', 'Psycho', 'Predator',
    // Q
    'Quantum of Solace', 'Quarantine', 'Quiz Show', 'Queen',
    // R
    'Ratatouille', 'Rocky', 'Rapunzel', 'Rango', 'RoboCop', 'Rear Window',
    // S
    'Shrek', 'Star Wars', 'Spider-Man', 'Sing', 'Soul', 'Superman', 'Scarface',
    // T
    'Tarzan', 'Toy Story', 'Titanic', 'Thor', 'Tron', 'Terminator', 'Transformers',
    // U
    'Up', 'Uncharted', 'Underworld', 'Unbreakable',
    // V
    'Venom', 'Vertigo', 'Valkyrie', 'Vanilla Sky',
    // W
    'WALL-E', 'Wicked', 'Wonder Woman', 'Whiplash', 'Willy Wonka', 'Wizard of Oz',
    // X
    'X-Men', 'Xanadu', 'XXX',
    // Y
    'Yesterday', 'Yellow Submarine', 'Yojimbo',
    // Z
    'Zootopia', 'Zodiac', 'Zoolander', 'Zorro',
  ],
  color: [
    // A
    'Amber', 'Aqua', 'Azure', 'Apricot', 'Amethyst', 'Auburn', 'Alabaster',
    // B
    'Blue', 'Brown', 'Black', 'Bronze', 'Beige', 'Burgundy', 'Blush', 'Brick',
    // C
    'Cyan', 'Crimson', 'Coral', 'Charcoal', 'Copper', 'Cobalt', 'Cerulean', 'Cream',
    // D
    'Denim', 'Drab', 'Dandelion', 'Dark green', 'Daffodil',
    // E
    'Emerald', 'Ebony', 'Eggshell', 'Ecru', 'Electric blue',
    // F
    'Fuchsia', 'Forest green', 'Flame', 'Fawn', 'Frost',
    // G
    'Green', 'Gold', 'Gray', 'Grey', 'Garnet', 'Ginger', 'Goldenrod',
    // H
    'Hazel', 'Honey', 'Hot pink', 'Heliotrope', 'Hunter green',
    // I
    'Indigo', 'Ivory', 'Iris', 'Ice blue', 'Imperial purple',
    // J
    'Jade', 'Jasmine', 'Jet black', 'Jonquil',
    // K
    'Khaki', 'Kelly green', 'Kobe',
    // L
    'Lime', 'Lavender', 'Lilac', 'Lemon', 'Lapis', 'Linen',
    // M
    'Magenta', 'Maroon', 'Mauve', 'Mint', 'Mustard', 'Midnight blue', 'Moss green',
    // N
    'Navy', 'Neon green', 'Nickel', 'Nude', 'Nutmeg',
    // O
    'Orange', 'Olive', 'Ochre', 'Onyx', 'Orchid', 'Opal',
    // P
    'Pink', 'Purple', 'Peach', 'Plum', 'Platinum', 'Periwinkle', 'Pewter', 'Prussian blue',
    // Q
    'Quartz', 'Quiksilver', 'Quiet gray',
    // R
    'Red', 'Rose', 'Ruby', 'Rust', 'Royal blue', 'Raspberry',
    // S
    'Silver', 'Scarlet', 'Sapphire', 'Salmon', 'Sage', 'Sepia', 'Sienna', 'Sky blue',
    // T
    'Teal', 'Turquoise', 'Tan', 'Taupe', 'Topaz', 'Tangerine', 'Titanium',
    // U
    'Ultramarine', 'Umber', 'Ultra pink',
    // V
    'Violet', 'Vanilla', 'Vermilion', 'Viridian',
    // W
    'White', 'Wheat', 'Wine', 'Wisteria', 'Warm gray',
    // X
    'Xanthic',
    // Y
    'Yellow', 'Yucca', 'Yale blue',
    // Z
    'Zomp', 'Zinc white',
  ],
};

// Normalized Set for fast O(1) membership check
export const NORMALIZED_SET: Record<CategoryId, Set<string>> = {
  name: new Set(RAW_DICTIONARY.name.map(normalizeWord)),
  place: new Set(RAW_DICTIONARY.place.map(normalizeWord)),
  animal: new Set(RAW_DICTIONARY.animal.map(normalizeWord)),
  thing: new Set(RAW_DICTIONARY.thing.map(normalizeWord)),
  food: new Set(RAW_DICTIONARY.food.map(normalizeWord)),
  movie: new Set(RAW_DICTIONARY.movie.map(normalizeWord)),
  color: new Set(RAW_DICTIONARY.color.map(normalizeWord)),
};

// Words indexed by category and starting letter
export const WORDS_BY_LETTER: Record<CategoryId, Record<string, string[]>> = {} as any;

for (const cat of EXTENDED_CATEGORIES) {
  WORDS_BY_LETTER[cat] = {};
  for (const word of RAW_DICTIONARY[cat]) {
    const nw = normalizeWord(word);
    if (!nw) continue;
    const letter = nw[0]!.toUpperCase();
    if (!WORDS_BY_LETTER[cat][letter]) {
      WORDS_BY_LETTER[cat][letter] = [];
    }
    WORDS_BY_LETTER[cat][letter].push(word);
  }
}

export function isWordInDictionary(category: CategoryId, word: string): boolean {
  const norm = normalizeWord(word);
  return NORMALIZED_SET[category]?.has(norm) ?? false;
}

export function getWordsForLetter(category: CategoryId, letter: string): string[] {
  const upper = letter.toUpperCase();
  return WORDS_BY_LETTER[category]?.[upper] ?? [];
}

/**
 * Select a word for a bot based on level and RNG.
 * - Easy: picks from common words (first 40% of words for that letter) or random.
 * - Normal: picks from typical words (first 60% of words for that letter).
 * - Hard: prefers uncommon words (last 50% of words for that letter, or least common).
 */
export function getBotWord(category: CategoryId, letter: string, level: BotLevel, rng: Rng): string | null {
  const words = getWordsForLetter(category, letter);
  if (!words || words.length === 0) return null;
  if (words.length === 1) return words[0]!;

  if (level === 'easy') {
    // Easy picks from the first few common words
    const limit = Math.max(1, Math.ceil(words.length * 0.4));
    return words[rng.int(limit)]!;
  }

  if (level === 'normal') {
    // Normal picks from middle/common words
    const limit = Math.max(1, Math.ceil(words.length * 0.7));
    return words[rng.int(limit)]!;
  }

  // Hard prefers uncommon / creative words from the latter half
  const start = Math.floor(words.length * 0.4);
  const pool = words.slice(start);
  return pool.length > 0 ? pool[rng.int(pool.length)]! : words[rng.int(words.length)]!;
}
