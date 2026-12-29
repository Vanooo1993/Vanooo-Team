// Shared by the calculator and visual inventory planner. Each entry is a label,
// planning volume, optional tariff key and optional manual review flag.
export const catalogue={
 'Sofas & seating':[
 ['2-seater sofa',1.15],['3-seater sofa',1.5,'sofas'],['4-seater sofa',1.95],['Corner / L-shaped sofa',2.5],['Corner sofa bed',2.7],['2-seater reclining sofa',1.35],['3-seater reclining sofa',1.8],['2-seater sofa bed',1.35],['3-seater sofa bed',1.75],['Sofa bed',1.5],['Chesterfield sofa',1.75],['Modular sofa section',.75],['Chaise longue',.9],['Loveseat',.9],['Futon',.75],['Pouffe',.14],['Footstool',.15],['Bean bag',.35],['Bench',.48]
 ],
 'Chairs & stools':[
 ['Armchair',.65],['Sofa chair',.65],['Chesterfield chair',.75],['Recliner chair',.8],['Dining chair',.2],['Office chair',.35],['Desk chair',.3],['Gaming chair',.4],['Folding chair',.06],['Rocking chair',.45],['Egg chair',.85],['Stool',.1],['Kitchen stool',.12],['Bar stool',.18],['Wheelchair',.3]
 ],
 'Wardrobes & bedroom storage':[
 ['Single wardrobe',.7],['Double wardrobe',1.25,'wardrobes'],['Triple wardrobe',1.85],['Quad wardrobe',2.4],['Sliding-door wardrobe',1.8],['Flat-packed wardrobe',.35],['Chest of drawers',.52,'chests'],['2-drawer chest',.23],['3-drawer chest',.4],['Tallboy',.5],['Bedside chest',.16],['Bedside table',.09,'bedsides'],['Dressing table',.55],['Clothes rail',.24],['Blanket box',.25],['Ottoman',.28],['Laundry basket',.1]
 ],
 'Beds & mattresses':[
 ['Single bed & mattress',.85],['Small double bed & mattress',1.25],['Double bed & mattress',1.42,'beds'],['King size bed & mattress',1.7],['Super king bed & mattress',2],['Single bed frame',.4],['Small double bed frame',.55],['Double bed frame',.65],['King size bed frame',.78],['Super king bed frame',.9],['Single mattress',.45],['Small double mattress',.6],['Double mattress',.77],['King size mattress',.92],['Super king mattress',1.1],['Bunk bed',1.35],['Single trundle bed',1],['Double trundle bed',1.6],['Divan base',.95],['Ottoman bed',1.65],['Cabin bed',1.2],['Headboard',.16],['Folding bed',.4],['Air bed',.08]
 ],
 'Tables & dining sets':[
 ['Coffee table',.25],['Round coffee table',.25],['Glass coffee table',.3],['Side table',.14],['Small table',.2],['Lamp table',.12],['Console table',.28],['Nest of tables',.18],['Kitchen table',.55],['Folding table',.15],['Round dining table',.65],['Extendable dining table',.8],['2-seater dining table',.35],['4-seater dining table',.55],['6-seater dining table',.8],['8-seater dining table',1],['4-seater dining table & chairs',1.35],['6-seater dining table & chairs',2],['8-seater dining table & chairs',2.6],['Breakfast bar',.45],['Kitchen island',1.2]
 ],
 'Cabinets & shelving':[
 ['Bookcase',.55],['Small bookcase',.28],['Large bookcase',.95],['Bookshelf',.2],['Shelf',.1],['Corner shelf',.15],['Shelving unit',.6],['Storage unit',.6],['Side unit',.35],['Wall unit',.7],['Display unit',.75],['Corner unit',.45],['Cabinet',.5],['Display cabinet',.85],['Glass cabinet',.65],['Corner cabinet',.4],['Shoe cabinet',.3],['Shoe rack',.12],['Bathroom cabinet',.2],['Wall cabinet',.25],['CD cabinet',.18],['Sideboard',.65],['Welsh dresser',1.15],['Drinks cabinet',.55],['Chest / trunk',.35],['Wine rack',.22],['Hall stand',.45],['Coat stand',.22],['Room divider',.25],
 ...['2x1','2x2','1x4','2x4','4x2','3x4','4x4','5x5'].map(size=>['Kallax '+size+' cube storage',Number(size[0])*Number(size[2])*.055])
 ],
 'Office & study':[
 ['Office desk',.6],['Small desk',.38],['Large desk',.85],['Corner desk',.95],['Corner desk with pedestal',1.1],['Twin pedestal desk',.9],['Standing desk',.6],['Electric standing desk',.65],['Bureau desk',.7],['Drawer unit',.25],['Plan chest',.8],['Filing cabinet',.4],['Small filing cabinet',.24],['Large filing cabinet',.6],['Office partition',.18],['Whiteboard',.1],['Safe',.3,null,true],['Photocopier',.6,null,true],['Shredder',.09]
 ],
 'Boxes, bags & luggage':[
 ['Moving box',.166,'boxes'],['Small box',.06],['Medium box',.1],['Large box',.166,'boxes'],['Cardboard box',.12],['Plastic box',.08],['Storage box',.1],['Wardrobe box',.45],['Box of books',.05],['Box of clothes',.14],['Archive box',.04],['Suitcase',.1],['Small bag',.04],['Large bag',.1],['Bin bag',.08],['Holdall',.08],['Backpack',.05],['Vacuum bag',.06],['Laundry bag',.09],['Bedding bag',.18]
 ],
 'Kitchen & appliances':[
 ['Fridge',.6],['Fridge freezer',.8],['American fridge freezer',1.35],['SMEG fridge freezer',.85],['Under-counter fridge',.32],['Mini fridge',.12],['Freezer',.55],['Chest freezer',.6],['Under-counter freezer',.32],['Upright freezer',.7],['Wine cooler',.28],['Washing machine',.35],['Tumble dryer',.35],['Washer dryer',.35],['Dishwasher',.35],['Slimline dishwasher',.25],['Cooker',.35],['Range cooker',.65,null,true],['Oven',.23],['Hob',.05],['Microwave',.08],['Coffee machine',.06],['Air fryer',.05],['Food mixer',.04],['Toaster',.02],['Kettle',.02],['Water dispenser',.16],['Kitchen trolley',.25],['Kitchen cupboard',.3],['Sink unit',.35]
 ],
 'TV, audio & computers':[
 ['Small TV (under 30 inches)',.07],['Medium TV (30–40 inches)',.12],['Large TV (over 40 inches)',.22],['TV (65 inches or larger)',.35],['TV stand',.35],['Media unit',.45],['Desktop computer',.1],['Computer monitor',.07],['Laptop',.02],['Printer',.08],['Projector',.04],['Games console',.03],['Speaker',.08],['Speaker stand',.05],['Soundbar',.04],['Hi-fi system',.15],['Turntable',.05],['Amplifier',.12],['Subwoofer',.1]
 ],
 'Home, lighting & décor':[
 ['Small mirror',.04],['Mirror',.09],['Large mirror',.16],['Full-length mirror',.14],['Picture / painting',.06],['Large framed artwork',.14],['Canvas',.06],['Clock',.04],['Grandfather clock',.55,null,true],['Table lamp',.06],['Floor lamp',.14],['Chandelier',.2],['Rug (rolled)',.14],['Carpet roll',.3],['Curtains',.07],['Blinds',.04],['House plant',.12],['Large plant',.45],['Plant stand',.15],['Vase',.05],['Fish tank (empty)',.25],['Pet crate',.25],['Cat tree',.42],['Dog bed',.15],['Vacuum cleaner',.1],['Carpet cleaner',.14],['Ironing board',.07],['Clothes airer',.06],['Air conditioning unit',.18],['Fan',.08],['Portable heater',.08],['Dehumidifier',.08],['Sewing machine',.08],['Knitting machine',.12]
 ],
 'Baby & children':[
 ['Cot',.45],['Cot bed',.62],['Cot mattress',.12],['Travel cot',.13],['Moses basket',.13],['Changing table',.4],['Pram',.3],['Pushchair / buggy',.2],['Child car seat',.13],['High chair',.18],['Playpen',.2],['Toy box',.18],['Baby clothes',.08],['Doll house',.2],['Child desk',.22],['Child chair',.08],['Kids bike',.25],['Ride-on toy',.2],['Stair gate',.04]
 ],
 'Garden & patio':[
 ['Garden table',.65],['Garden chair',.24],['Garden furniture set',1.8],['Patio set',1.5],['Garden bench',.65],['Rattan outdoor chair',.35],['Rattan armchair',.55],['Rattan stool',.15],['Rattan 2-seater sofa',1],['Rattan 3-seater sofa',1.5],['Rattan L-shaped sofa',2.3],['Sun lounger',.35],['Parasol',.13],['Parasol base',.06],['BBQ',.5],['Fire pit',.3],['Patio heater',.35],['Hammock',.15],['Gazebo (packed)',.25],['Garden storage box',.5],['Shed (dismantled)',1.6,null,true],['Garden arbour',1,null,true],['Garden pond',.6],['Garden pot',.12],['Planter',.25],['Lawn mower',.35],['Garden strimmer',.1],['Hedge trimmer',.08],['Garden shredder',.25],['Garden spade',.05],['Garden fork',.05],['Wheelbarrow',.45],['Hose reel',.1],['Swing playset',1.2],['Trampoline (packed)',.55],['Playhouse',.95]
 ],
 'Sport & fitness':[
 ['Bicycle',.5],['Ladies bike',.5],['Mountain bike',.55],['Racing bike',.45],['Tandem bike',.75],['Folding bike',.22],['Electric bike',.55],['Bike box',.3],['Bike wheels (pair)',.1],['Bike rack',.15],['Exercise bike',.5],['Spin bike',.5],['Treadmill',.95],['Cross trainer',.95],['Rowing machine',.68],['Rowing machine in 2 parts',.45],['Multigym',1.6,null,true],['Weights',.1,null,true],['Weight bench',.45],['Golf clubs',.15],['Skis',.07],['Snowboard',.09],['Surfboard',.22],['Kayak',.7,null,true],['Camping equipment',.3],['Outdoor table tennis table',.8],['Pool table',1.6,null,true],['Scooter',.12]
 ],
 'Music & leisure':[
 ['Piano keyboard',.14],['Electronic piano',.48],['Piano stool',.12],['Upright piano',1.2,null,true],['Grand piano',2.7,null,true],['Guitar',.12],['Cello',.18],['Violin',.04],['Drum kit',.7],['Music stand',.04],['Record box',.06],['Easel',.12],['Fruit machine',.7,null,true],['Arcade machine',1,null,true],['Pinball machine',1.1,null,true],['Vending machine',1.4,null,true]
 ],
 'Garage, tools & fittings':[
 ['Tool box',.09],['Tool chest',.4],['Tools',.1],['Power tool',.06],['Screwdriver set',.02],['Workbench',.8],['Ladder',.18],['Stepladder',.13],['Pressure washer',.14],['Garage shelving',.7],['Motorbike frame',.4],['Car wheel',.1],['Tyre',.09],['Roof box',.5],['Roof rack',.15],['Door',.14],['Window',.16],['Radiator',.1],['Vanity unit',.42],['Washstand',.35],['Free-standing bath',.75,null,true],['Shower unit',.6],['Flooring pack',.04],['Worktop',.18]
 ]
}
