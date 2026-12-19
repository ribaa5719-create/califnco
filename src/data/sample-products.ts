import { PRODUCT_CATEGORIES, type Product, type ProductCategory } from '@califnco/shared';

interface ProductSeed {
  id: string;
  brand: string;
  name: string;
  priceInRupees: number;
  rating: number;
  reviewCount: number;
  stockQuantity: number;
  capacityOrPack: string;
  output: string;
  warranty: string;
  suitableFor: string;
  highlight: string;
}

interface CategorySeed {
  category: ProductCategory;
  technology: string;
  products: ProductSeed[];
}

const productImageUrls: Record<string, string> = {
  'ro-101': 'https://images.unsplash.com/photo-1669211659110-3f3db4119b65?auto=format&fit=crop&w=900&q=80',
  'ro-102': 'https://images.unsplash.com/photo-1589986005992-68bc7aa343c2?auto=format&fit=crop&w=900&q=80',
  'ro-103': 'https://images.unsplash.com/photo-1669211659202-722981df44f8?auto=format&fit=crop&w=900&q=80',
  'ro-104': 'https://images.unsplash.com/photo-1654220691341-be23a137bd0c?auto=format&fit=crop&w=900&q=80',
  'ro-105': 'https://images.unsplash.com/photo-1614598642118-7841d2d5bc18?auto=format&fit=crop&w=900&q=80',
  'ro-106': 'https://images.unsplash.com/photo-1667404164793-5d73efb57b47?auto=format&fit=crop&w=900&q=80',
  'ro-107': 'https://images.unsplash.com/photo-1661767013569-da7dce8ea409?auto=format&fit=crop&w=900&q=80',
  'ro-108': 'https://images.unsplash.com/photo-1662454378069-fb8a9c6c0c88?auto=format&fit=crop&w=900&q=80',
  'ro-109': 'https://images.unsplash.com/photo-1667404202905-4335b5370d96?auto=format&fit=crop&w=900&q=80',
  'ro-110': 'https://images.unsplash.com/photo-1662647343432-a8710bfd6162?auto=format&fit=crop&w=900&q=80',
  'uv-201': 'https://images.unsplash.com/photo-1662647344507-3c22aa88397d?auto=format&fit=crop&w=900&q=80',
  'uv-202': 'https://images.unsplash.com/photo-1616996691604-26dfd478cbbc?auto=format&fit=crop&w=900&q=80',
  'uv-203': 'https://images.unsplash.com/photo-1616996692022-60cb0f438b0d?auto=format&fit=crop&w=900&q=80',
  'uv-204': 'https://images.unsplash.com/photo-1766325693346-6279a63b1fba?auto=format&fit=crop&w=900&q=80',
  'uv-205': 'https://images.unsplash.com/photo-1616996690916-a4d9af24295d?auto=format&fit=crop&w=900&q=80',
  'uv-206': 'https://images.unsplash.com/photo-1571712704100-5cade806bf6d?auto=format&fit=crop&w=900&q=80',
  'uv-207': 'https://images.unsplash.com/photo-1656082352918-75e24cb6d06c?auto=format&fit=crop&w=900&q=80',
  'uv-208': 'https://images.unsplash.com/photo-1660053156709-8e8bd69b1c19?auto=format&fit=crop&w=900&q=80',
  'uf-301': 'https://images.unsplash.com/photo-1624520629915-b0e93365c56f?auto=format&fit=crop&w=900&q=80',
  'uf-302': 'https://images.unsplash.com/photo-1624361919151-0d76b3f6910a?auto=format&fit=crop&w=900&q=80',
  'uf-303': 'https://images.unsplash.com/photo-1610841997568-8db781f3058b?auto=format&fit=crop&w=900&q=80',
  'uf-304': 'https://images.unsplash.com/photo-1653543362916-f7df09926982?auto=format&fit=crop&w=900&q=80',
  'uf-305': 'https://images.unsplash.com/photo-1606342384762-ddf691b59885?auto=format&fit=crop&w=900&q=80',
  'uf-306': 'https://images.unsplash.com/photo-1777118947168-b6e806cb80cf?auto=format&fit=crop&w=900&q=80',
  'uf-307': 'https://images.unsplash.com/photo-1626806787426-5910811b6325?auto=format&fit=crop&w=900&q=80',
  'rouv-401': 'https://images.unsplash.com/photo-1628239532623-c035054bff4e?auto=format&fit=crop&w=900&q=80',
  'rouv-402': 'https://images.unsplash.com/photo-1659346435902-9bd10146b5d9?auto=format&fit=crop&w=900&q=80',
  'rouv-403': 'https://images.unsplash.com/photo-1655808166424-9b543b6982fa?auto=format&fit=crop&w=900&q=80',
  'rouv-404': 'https://images.unsplash.com/photo-1662647344062-b0cdb1ed7227?auto=format&fit=crop&w=900&q=80',
  'rouv-405': 'https://images.unsplash.com/photo-1662460150087-541eed218e0b?auto=format&fit=crop&w=900&q=80',
  'rouv-406': 'https://images.unsplash.com/photo-1662647343354-5a03bbbd1d45?auto=format&fit=crop&w=900&q=80',
  'rouv-407': 'https://images.unsplash.com/photo-1662460149857-2759c9b2c6f5?auto=format&fit=crop&w=900&q=80',
  'rouv-408': 'https://images.unsplash.com/photo-1662647343598-951788d86310?auto=format&fit=crop&w=900&q=80',
  'rouv-409': 'https://images.unsplash.com/photo-1657778752979-90b85022f6fa?auto=format&fit=crop&w=900&q=80',
  'rouv-410': 'https://images.unsplash.com/photo-1663253092446-c896426e7968?auto=format&fit=crop&w=900&q=80',
  'disp-501': 'https://images.unsplash.com/photo-1780590107737-9381035b8265?auto=format&fit=crop&w=900&q=80',
  'disp-502': 'https://images.unsplash.com/photo-1795605997911-156868f68263?auto=format&fit=crop&w=900&q=80',
  'disp-503': 'https://images.unsplash.com/photo-1544198841-10f34f31f8dd?auto=format&fit=crop&w=900&q=80',
  'disp-504': 'https://images.unsplash.com/photo-1763979513824-79d7fd923509?auto=format&fit=crop&w=900&q=80',
  'disp-505': 'https://images.unsplash.com/photo-1795605997896-823aa6e4b1ef?auto=format&fit=crop&w=900&q=80',
  'acc-601': 'https://images.unsplash.com/photo-1737317085661-629fe50f693a?auto=format&fit=crop&w=900&q=80',
  'acc-602': 'https://images.unsplash.com/photo-1603540611156-91edcc709980?auto=format&fit=crop&w=900&q=80',
  'acc-603': 'https://images.unsplash.com/photo-1603540611198-dc132cfc4d8d?auto=format&fit=crop&w=900&q=80',
  'acc-604': 'https://images.unsplash.com/photo-1701478008235-da625f3d72d5?auto=format&fit=crop&w=900&q=80',
  'acc-605': 'https://images.unsplash.com/photo-1775202313737-abaabb5a3eca?auto=format&fit=crop&w=900&q=80',
  'acc-606': 'https://images.unsplash.com/photo-1651953960160-9344af4208e0?auto=format&fit=crop&w=900&q=80',
  'acc-607': 'https://images.unsplash.com/photo-1700497918461-c6bf827cad58?auto=format&fit=crop&w=900&q=80',
  'acc-608': 'https://images.unsplash.com/photo-1785370145248-142d955626e1?auto=format&fit=crop&w=900&q=80',
  'acc-609': 'https://images.unsplash.com/photo-1786918467070-65f61fcbe44f?auto=format&fit=crop&w=900&q=80',
  'acc-610': 'https://images.unsplash.com/photo-1643324520514-8ed019f29561?auto=format&fit=crop&w=900&q=80',
};

function imageUrlFor(productId: string): string {
  const imageUrl = productImageUrls[productId];
  if (!imageUrl) {
    throw new Error(`Sample product "${productId}" is missing an image URL.`);
  }

  return imageUrl;
}

const categories: CategorySeed[] = [
  {
    category: PRODUCT_CATEGORIES.roWaterPurifier,
    technology: 'Reverse osmosis (RO)',
    products: [
      { id: 'ro-101', brand: 'Califnco', name: 'PureFlow R8', priceInRupees: 13990, rating: 4.7, reviewCount: 286, stockQuantity: 18, capacityOrPack: '8 L tank', output: '15 L/hour', warranty: '1 year', suitableFor: 'Borewell and high-TDS water', highlight: '7-stage filtration with mineral balancing' },
      { id: 'ro-102', brand: 'AquaVera', name: 'Boreal RO 10', priceInRupees: 16490, rating: 4.5, reviewCount: 164, stockQuantity: 12, capacityOrPack: '10 L tank', output: '18 L/hour', warranty: '1 year', suitableFor: 'Mixed-source household water', highlight: 'Copper-enriched mineral cartridge' },
      { id: 'ro-103', brand: 'ClearSpring', name: 'Nira RO Compact', priceInRupees: 10990, rating: 4.3, reviewCount: 98, stockQuantity: 24, capacityOrPack: '7 L tank', output: '12 L/hour', warranty: '1 year', suitableFor: 'Small homes with high-TDS supply', highlight: 'Space-saving wall-mount design' },
      { id: 'ro-104', brand: 'HydroNest', name: 'RO Max 12', priceInRupees: 18990, rating: 4.6, reviewCount: 207, stockQuantity: 9, capacityOrPack: '12 L tank', output: '20 L/hour', warranty: '2 years', suitableFor: 'Large families and borewell water', highlight: 'High-recovery membrane with leak alert' },
      { id: 'ro-105', brand: 'PureArc', name: 'MineralRO Seven', priceInRupees: 14990, rating: 4.4, reviewCount: 121, stockQuantity: 15, capacityOrPack: '8 L tank', output: '15 L/hour', warranty: '1 year', suitableFor: 'Municipal and tanker water', highlight: 'Taste enhancer with mineral guard' },
      { id: 'ro-106', brand: 'Califnco', name: 'AquaShield RO 9', priceInRupees: 17490, rating: 4.8, reviewCount: 342, stockQuantity: 11, capacityOrPack: '9 L tank', output: '18 L/hour', warranty: '2 years', suitableFor: 'Borewell water up to high TDS', highlight: 'Smart filter-life indicator' },
      { id: 'ro-107', brand: 'AquaVera', name: 'Terra RO Pure', priceInRupees: 12490, rating: 4.2, reviewCount: 77, stockQuantity: 20, capacityOrPack: '7 L tank', output: '13 L/hour', warranty: '1 year', suitableFor: 'Apartments with variable water sources', highlight: 'Auto-flush membrane protection' },
      { id: 'ro-108', brand: 'ClearSpring', name: 'Vertex RO Plus', priceInRupees: 19990, rating: 4.7, reviewCount: 193, stockQuantity: 7, capacityOrPack: '10 L tank', output: '20 L/hour', warranty: '2 years', suitableFor: 'High-TDS borewell and tanker water', highlight: 'Digital purity and service indicators' },
      { id: 'ro-109', brand: 'HydroNest', name: 'Sora RO 8', priceInRupees: 13490, rating: 4.1, reviewCount: 65, stockQuantity: 0, capacityOrPack: '8 L tank', output: '14 L/hour', warranty: '1 year', suitableFor: 'Small and medium households', highlight: 'Detachable tank for easy cleaning' },
      { id: 'ro-110', brand: 'PureArc', name: 'WellSpring RO 11', priceInRupees: 18490, rating: 4.6, reviewCount: 156, stockQuantity: 13, capacityOrPack: '11 L tank', output: '19 L/hour', warranty: '2 years', suitableFor: 'Private wells and hard water', highlight: 'TDS adjustment and mineral stage' },
    ],
  },
  {
    category: PRODUCT_CATEGORIES.uvWaterPurifier,
    technology: 'Ultraviolet (UV) disinfection',
    products: [
      { id: 'uv-201', brand: 'Califnco', name: 'ClearRay UV 7', priceInRupees: 7490, rating: 4.5, reviewCount: 178, stockQuantity: 21, capacityOrPack: '7 L tank', output: '30 L/hour', warranty: '1 year', suitableFor: 'Low-TDS municipal water', highlight: 'UV chamber with lamp-life alert' },
      { id: 'uv-202', brand: 'AquaVera', name: 'Luma UV 8', priceInRupees: 8290, rating: 4.4, reviewCount: 133, stockQuantity: 16, capacityOrPack: '8 L tank', output: '35 L/hour', warranty: '1 year', suitableFor: 'Municipal and treated supply', highlight: 'Automatic UV shutoff when tank is full' },
      { id: 'uv-203', brand: 'ClearSpring', name: 'RayPure Mini', priceInRupees: 5990, rating: 4.2, reviewCount: 91, stockQuantity: 28, capacityOrPack: '5 L tank', output: '25 L/hour', warranty: '1 year', suitableFor: 'Compact kitchens and low-TDS water', highlight: 'Compact countertop footprint' },
      { id: 'uv-204', brand: 'HydroNest', name: 'UV Safe 10', priceInRupees: 9490, rating: 4.6, reviewCount: 212, stockQuantity: 10, capacityOrPack: '10 L tank', output: '40 L/hour', warranty: '2 years', suitableFor: 'Treated water with microbial risk', highlight: 'Dual UV intensity monitoring' },
      { id: 'uv-205', brand: 'PureArc', name: 'Astra UV Wall', priceInRupees: 6990, rating: 4.1, reviewCount: 58, stockQuantity: 19, capacityOrPack: '6 L tank', output: '28 L/hour', warranty: '1 year', suitableFor: 'Municipal water in small homes', highlight: 'Slim wall-mounted body' },
      { id: 'uv-206', brand: 'Califnco', name: 'BrightWave UV 9', priceInRupees: 8990, rating: 4.8, reviewCount: 304, stockQuantity: 14, capacityOrPack: '9 L tank', output: '38 L/hour', warranty: '2 years', suitableFor: 'Low-TDS water requiring disinfection', highlight: 'UV lamp status and service reminder' },
      { id: 'uv-207', brand: 'AquaVera', name: 'UVCare Plus', priceInRupees: 7890, rating: 4.3, reviewCount: 104, stockQuantity: 8, capacityOrPack: '7 L tank', output: '32 L/hour', warranty: '1 year', suitableFor: 'Apartment and office use', highlight: 'Food-grade storage tank' },
      { id: 'uv-208', brand: 'ClearSpring', name: 'Photon UV 12', priceInRupees: 10490, rating: 4.7, reviewCount: 189, stockQuantity: 0, capacityOrPack: '12 L tank', output: '42 L/hour', warranty: '2 years', suitableFor: 'Large families using treated water', highlight: 'High-capacity UV disinfection chamber' },
    ],
  },
  {
    category: PRODUCT_CATEGORIES.ufWaterPurifier,
    technology: 'Ultrafiltration (UF)',
    products: [
      { id: 'uf-301', brand: 'Califnco', name: 'PureMesh UF 8', priceInRupees: 4990, rating: 4.4, reviewCount: 142, stockQuantity: 23, capacityOrPack: '8 L tank', output: '20 L/hour', warranty: '1 year', suitableFor: 'Low-TDS water with visible sediment', highlight: 'No electricity required' },
      { id: 'uf-302', brand: 'AquaVera', name: 'FlowGuard UF', priceInRupees: 4290, rating: 4.2, reviewCount: 86, stockQuantity: 17, capacityOrPack: '7 L tank', output: '18 L/hour', warranty: '1 year', suitableFor: 'Municipal water during supply cuts', highlight: 'Hollow-fibre membrane filtration' },
      { id: 'uf-303', brand: 'ClearSpring', name: 'Natura UF 10', priceInRupees: 5690, rating: 4.6, reviewCount: 205, stockQuantity: 11, capacityOrPack: '10 L tank', output: '22 L/hour', warranty: '1 year', suitableFor: 'Low-TDS and mildly turbid water', highlight: 'Washable pre-filter included' },
      { id: 'uf-304', brand: 'HydroNest', name: 'UF Pocket 6', priceInRupees: 3490, rating: 4.1, reviewCount: 53, stockQuantity: 30, capacityOrPack: '6 L tank', output: '16 L/hour', warranty: '1 year', suitableFor: 'Small kitchens and rented homes', highlight: 'Tool-free cartridge replacement' },
      { id: 'uf-305', brand: 'PureArc', name: 'AquaMesh UF Plus', priceInRupees: 6290, rating: 4.5, reviewCount: 116, stockQuantity: 9, capacityOrPack: '9 L tank', output: '24 L/hour', warranty: '2 years', suitableFor: 'Municipal and stored water', highlight: 'Four-stage sediment and UF treatment' },
      { id: 'uf-306', brand: 'Califnco', name: 'ClearPath UF 7', priceInRupees: 4590, rating: 4.3, reviewCount: 97, stockQuantity: 14, capacityOrPack: '7 L tank', output: '19 L/hour', warranty: '1 year', suitableFor: 'Low-TDS water with particulate matter', highlight: 'Compact wall-mount installation' },
      { id: 'uf-307', brand: 'AquaVera', name: 'Streamline UF 12', priceInRupees: 6990, rating: 4.7, reviewCount: 173, stockQuantity: 6, capacityOrPack: '12 L tank', output: '26 L/hour', warranty: '2 years', suitableFor: 'Large households with low-TDS supply', highlight: 'Large storage with filter-change dial' },
    ],
  },
  {
    category: PRODUCT_CATEGORIES.roUvWaterPurifier,
    technology: 'RO, UV and mineral balancing',
    products: [
      { id: 'rouv-401', brand: 'Califnco', name: 'AquaFusion RO+UV 8', priceInRupees: 16990, rating: 4.8, reviewCount: 412, stockQuantity: 16, capacityOrPack: '8 L tank', output: '18 L/hour', warranty: '2 years', suitableFor: 'Borewell, tanker and municipal water', highlight: 'RO membrane followed by UV polishing' },
      { id: 'rouv-402', brand: 'AquaVera', name: 'DualPure 10', priceInRupees: 19490, rating: 4.6, reviewCount: 238, stockQuantity: 12, capacityOrPack: '10 L tank', output: '20 L/hour', warranty: '2 years', suitableFor: 'Mixed-source water in family homes', highlight: 'Copper mineral stage and UV chamber' },
      { id: 'rouv-403', brand: 'ClearSpring', name: 'TriGuard RO+UV', priceInRupees: 15490, rating: 4.4, reviewCount: 129, stockQuantity: 20, capacityOrPack: '8 L tank', output: '16 L/hour', warranty: '1 year', suitableFor: 'High-TDS and microbial concerns', highlight: 'Six-stage filtration with UV protection' },
      { id: 'rouv-404', brand: 'HydroNest', name: 'NovaPure 12 Duo', priceInRupees: 21990, rating: 4.7, reviewCount: 267, stockQuantity: 7, capacityOrPack: '12 L tank', output: '22 L/hour', warranty: '2 years', suitableFor: 'Large families and borewell supply', highlight: 'Smart TDS control with UV monitoring' },
      { id: 'rouv-405', brand: 'PureArc', name: 'CrystalRoute 9', priceInRupees: 17990, rating: 4.5, reviewCount: 144, stockQuantity: 11, capacityOrPack: '9 L tank', output: '19 L/hour', warranty: '2 years', suitableFor: 'Apartments using tanker water', highlight: 'Mineral guard and filter-life display' },
      { id: 'rouv-406', brand: 'Califnco', name: 'PureFlow Duo Max', priceInRupees: 20990, rating: 4.9, reviewCount: 501, stockQuantity: 5, capacityOrPack: '10 L tank', output: '22 L/hour', warranty: '3 years', suitableFor: 'High-TDS borewell and mixed supplies', highlight: 'Copper balance, UV and auto-flush' },
      { id: 'rouv-407', brand: 'AquaVera', name: 'BluePeak RO+UV 7', priceInRupees: 14990, rating: 4.2, reviewCount: 83, stockQuantity: 18, capacityOrPack: '7 L tank', output: '16 L/hour', warranty: '1 year', suitableFor: 'Small homes with variable water quality', highlight: 'Compact dual-treatment system' },
      { id: 'rouv-408', brand: 'ClearSpring', name: 'EverClear Duo 11', priceInRupees: 19990, rating: 4.6, reviewCount: 198, stockQuantity: 0, capacityOrPack: '11 L tank', output: '21 L/hour', warranty: '2 years', suitableFor: 'Tanker and borewell water', highlight: 'UV-safe storage and mineral cartridge' },
      { id: 'rouv-409', brand: 'HydroNest', name: 'AeroPure Hybrid', priceInRupees: 18490, rating: 4.3, reviewCount: 108, stockQuantity: 9, capacityOrPack: '8 L tank', output: '18 L/hour', warranty: '2 years', suitableFor: 'Urban homes with changing supply sources', highlight: 'Low-pressure start and auto-flush' },
      { id: 'rouv-410', brand: 'PureArc', name: 'TerraShield RO+UV 10', priceInRupees: 22990, rating: 4.8, reviewCount: 316, stockQuantity: 4, capacityOrPack: '10 L tank', output: '24 L/hour', warranty: '3 years', suitableFor: 'High-TDS water and larger households', highlight: 'Seven-stage purification with UV final pass' },
    ],
  },
  {
    category: PRODUCT_CATEGORIES.waterDispenser,
    technology: 'Hot, ambient and cold water dispensing',
    products: [
      { id: 'disp-501', brand: 'Califnco', name: 'HydraPoint Floor Dispenser', priceInRupees: 11490, rating: 4.6, reviewCount: 173, stockQuantity: 8, capacityOrPack: 'Top-load bottle', output: 'Hot and ambient taps', warranty: '1 year', suitableFor: 'Homes and small offices', highlight: 'Child-safe hot-water lock' },
      { id: 'disp-502', brand: 'AquaVera', name: 'ChillSpring 3-Tap', priceInRupees: 15990, rating: 4.5, reviewCount: 119, stockQuantity: 6, capacityOrPack: 'Top-load bottle', output: 'Hot, cold and ambient taps', warranty: '1 year', suitableFor: 'Shared family and office spaces', highlight: 'Stainless-steel cold-water tank' },
      { id: 'disp-503', brand: 'ClearSpring', name: 'CounterFlow Compact', priceInRupees: 8990, rating: 4.2, reviewCount: 74, stockQuantity: 13, capacityOrPack: 'Countertop format', output: 'Hot and ambient taps', warranty: '1 year', suitableFor: 'Pantries with limited floor space', highlight: 'Compact body with removable drip tray' },
      { id: 'disp-504', brand: 'HydroNest', name: 'OfficeWave Pro', priceInRupees: 18990, rating: 4.7, reviewCount: 208, stockQuantity: 3, capacityOrPack: 'Bottom-load bottle', output: 'Hot, cold and ambient taps', warranty: '2 years', suitableFor: 'Busy offices and reception areas', highlight: 'Bottom-load cabinet and low-water alert' },
      { id: 'disp-505', brand: 'PureArc', name: 'ThermaCool 2', priceInRupees: 13490, rating: 4.3, reviewCount: 96, stockQuantity: 0, capacityOrPack: 'Top-load bottle', output: 'Hot and cold taps', warranty: '1 year', suitableFor: 'Homes needing chilled and hot water', highlight: 'Energy-saving compressor cooling' },
    ],
  },
  {
    category: PRODUCT_CATEGORIES.filtersAccessories,
    technology: 'Replacement filtration and purifier accessories',
    products: [
      { id: 'acc-601', brand: 'Califnco', name: 'RO Sediment Pre-Filter', priceInRupees: 490, rating: 4.5, reviewCount: 341, stockQuantity: 65, capacityOrPack: '1 cartridge', output: '10-inch inline', warranty: '6 months', suitableFor: 'Compatible RO purifier inlet lines', highlight: 'Captures sand, rust and visible particles' },
      { id: 'acc-602', brand: 'AquaVera', name: 'Carbon Block Filter 10', priceInRupees: 790, rating: 4.4, reviewCount: 227, stockQuantity: 48, capacityOrPack: '1 cartridge', output: '10-inch inline', warranty: '6 months', suitableFor: 'Standard domestic RO systems', highlight: 'Reduces chlorine, odour and taste impurities' },
      { id: 'acc-603', brand: 'ClearSpring', name: 'Mineral Balance Cartridge', priceInRupees: 1190, rating: 4.6, reviewCount: 183, stockQuantity: 34, capacityOrPack: '1 cartridge', output: 'Inline post-filter', warranty: '6 months', suitableFor: 'RO systems with a post-treatment stage', highlight: 'Adds a balanced mineral taste profile' },
      { id: 'acc-604', brand: 'HydroNest', name: 'RO Membrane 75 GPD', priceInRupees: 1890, rating: 4.7, reviewCount: 264, stockQuantity: 21, capacityOrPack: '1 membrane', output: '75 gallons per day', warranty: '1 year', suitableFor: 'Compatible 75 GPD RO housings', highlight: 'Fine-pore membrane for dissolved solids' },
      { id: 'acc-605', brand: 'PureArc', name: 'UV Lamp Replacement 11W', priceInRupees: 1490, rating: 4.3, reviewCount: 102, stockQuantity: 16, capacityOrPack: '1 UV lamp', output: '11 W rated lamp', warranty: '6 months', suitableFor: 'Compatible 11 W UV purifier chambers', highlight: 'Replacement lamp with safety sleeve' },
      { id: 'acc-606', brand: 'Califnco', name: 'UF Hollow Fibre Cartridge', priceInRupees: 990, rating: 4.5, reviewCount: 158, stockQuantity: 27, capacityOrPack: '1 cartridge', output: 'Inline UF stage', warranty: '6 months', suitableFor: 'Compatible domestic UF systems', highlight: 'Washable membrane cartridge' },
      { id: 'acc-607', brand: 'AquaVera', name: 'Universal Filter Set 3-Pack', priceInRupees: 1690, rating: 4.6, reviewCount: 196, stockQuantity: 42, capacityOrPack: '3 cartridges', output: 'Sediment, carbon and post-filter', warranty: '6 months', suitableFor: 'Compatible multi-stage RO purifiers', highlight: 'Convenient three-stage replacement kit' },
      { id: 'acc-608', brand: 'ClearSpring', name: 'Food-Grade 8L Storage Tank', priceInRupees: 2490, rating: 4.2, reviewCount: 61, stockQuantity: 9, capacityOrPack: '8 L tank', output: 'RO storage accessory', warranty: '1 year', suitableFor: 'Purifiers with compatible tank fittings', highlight: 'Opaque food-grade tank body' },
      { id: 'acc-609', brand: 'HydroNest', name: 'Leak Stop Connector Kit', priceInRupees: 590, rating: 4.1, reviewCount: 49, stockQuantity: 31, capacityOrPack: '6 connectors', output: '1/4-inch tubing fittings', warranty: '6 months', suitableFor: 'Common domestic purifier tubing', highlight: 'Quick-connect fittings with shutoff valve' },
      { id: 'acc-610', brand: 'PureArc', name: 'Sediment Filter 5-Pack', priceInRupees: 1290, rating: 4.8, reviewCount: 308, stockQuantity: 56, capacityOrPack: '5 cartridges', output: '10-inch inline', warranty: '6 months', suitableFor: 'Compatible standard pre-filter housings', highlight: 'Multi-pack for scheduled filter changes' },
    ],
  },
];

const seedTimestamp = '2026-12-17T00:00:00.000Z';

export const sampleProducts: Product[] = categories.flatMap((group) =>
  group.products.map((seed) => ({
    id: seed.id,
    sku: `CFN-${seed.id.toUpperCase()}`,
    slug: `${seed.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${seed.id}`,
    brand: seed.brand,
    name: seed.name,
    description: `${seed.name} by ${seed.brand} is designed for ${seed.suitableFor.toLowerCase()}. ${seed.highlight}.`,
    category: group.category,
    images: [
      {
        secureUrl: imageUrlFor(seed.id),
        altText: `${seed.brand} ${seed.name}`,
      },
    ],
    retailPrice: {
      amountInPaise: seed.priceInRupees * 100,
      currency: 'INR',
    },
    rating: seed.rating,
    reviewCount: seed.reviewCount,
    stockQuantity: seed.stockQuantity,
    specifications: {
      'Purification / product type': group.technology,
      'Storage / pack': seed.capacityOrPack,
      'Rated output': seed.output,
      'Suitable for': seed.suitableFor,
      Warranty: seed.warranty,
      'Key feature': seed.highlight,
    },
    isActive: true,
    createdAt: seedTimestamp,
    updatedAt: seedTimestamp,
  }))
);

if (sampleProducts.length !== 50 || new Set(sampleProducts.map(({ id }) => id)).size !== 50) {
  throw new Error('Sample catalogue must contain 50 products with unique IDs.');
}

const imageUrls = sampleProducts.map(({ images }) => images[0]?.secureUrl);
if (
  imageUrls.some((imageUrl) => !imageUrl?.startsWith('https://')) ||
  new Set(imageUrls).size !== 50
) {
  throw new Error('Sample catalogue must contain 50 products with unique HTTPS image URLs.');
}
