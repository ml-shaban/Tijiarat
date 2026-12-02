export interface AttrSeed {
  key: string; label: string; type: 'TEXT' | 'NUMBER' | 'SELECT' | 'BOOLEAN';
  required?: boolean; options?: string[]; min?: number; max?: number; unit?: string;
}
export interface CategorySeed { name: string; icon: string; children: string[]; attributes?: AttrSeed[] }

const YEAR_MAX = new Date().getFullYear() + 1;

// Note: brand and condition are first-class listing fields, so they are not repeated as attributes.
export const CATEGORIES: CategorySeed[] = [
  {
    name: 'Mobiles & Tablets', icon: 'smartphone',
    children: ['Mobile Phones', 'Tablets', 'Mobile Accessories', 'Smart Watches'],
    attributes: [
      { key: 'model', label: 'Model', type: 'TEXT' },
      { key: 'storage', label: 'Storage', type: 'SELECT', options: ['8 GB', '16 GB', '32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'] },
      { key: 'ram', label: 'RAM', type: 'SELECT', options: ['1 GB', '2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB'] },
      { key: 'color', label: 'Color', type: 'TEXT' },
      { key: 'pta_approved', label: 'PTA approved', type: 'BOOLEAN' },
    ],
  },
  { name: 'Electronics & Appliances', icon: 'tv', children: ['Computers & Laptops', 'TVs & Video', 'Cameras', 'Air Conditioners & Coolers', 'Refrigerators & Freezers', 'Washing Machines', 'Kitchen Appliances', 'Gaming'] },
  {
    name: 'Vehicles', icon: 'car',
    children: ['Cars', 'Motorcycles', 'Auto Parts & Accessories', 'Bicycles', 'Rickshaws & Commercial Vehicles'],
    attributes: [
      { key: 'model', label: 'Model', type: 'TEXT' },
      { key: 'year', label: 'Year', type: 'NUMBER', min: 1950, max: YEAR_MAX },
      { key: 'mileage', label: 'Mileage', type: 'NUMBER', min: 0, max: 2000000, unit: 'km' },
      { key: 'transmission', label: 'Transmission', type: 'SELECT', options: ['Manual', 'Automatic'] },
      { key: 'fuel_type', label: 'Fuel type', type: 'SELECT', options: ['Petrol', 'Diesel', 'CNG', 'LPG', 'Hybrid', 'Electric'] },
      { key: 'engine_capacity', label: 'Engine capacity', type: 'NUMBER', min: 20, max: 10000, unit: 'cc' },
    ],
  },
  {
    name: 'Property', icon: 'home',
    children: ['Houses', 'Apartments & Flats', 'Plots & Land', 'Shops & Offices', 'Rooms & Portions'],
    attributes: [
      { key: 'property_type', label: 'Property type', type: 'SELECT', required: true, options: ['House', 'Apartment', 'Plot', 'Shop', 'Office', 'Room', 'Farm House', 'Other'] },
      { key: 'bedrooms', label: 'Bedrooms', type: 'NUMBER', min: 0, max: 30 },
      { key: 'bathrooms', label: 'Bathrooms', type: 'NUMBER', min: 0, max: 30 },
      { key: 'area', label: 'Area', type: 'NUMBER', required: true, min: 0.1, max: 10000000 },
      { key: 'area_unit', label: 'Area unit', type: 'SELECT', required: true, options: ['Marla', 'Kanal', 'Sq. Ft.', 'Sq. Yd.', 'Sq. M.'] },
      { key: 'furnishing', label: 'Furnishing status', type: 'SELECT', options: ['Furnished', 'Semi-furnished', 'Unfurnished'] },
    ],
  },
  { name: 'Furniture & Home Decor', icon: 'sofa', children: ['Sofas & Chairs', 'Beds & Wardrobes', 'Tables & Dining', 'Home Decor', 'Kitchenware & Utensils'] },
  { name: 'Fashion & Beauty', icon: 'shirt', children: ["Men's Clothing", "Women's Clothing", "Kids' Clothing", 'Footwear', 'Watches & Jewellery', 'Beauty & Personal Care'] },
  { name: 'Sports & Hobbies', icon: 'dumbbell', children: ['Gym & Fitness', 'Sports Equipment', 'Musical Instruments', 'Hobbies & Collectibles'] },
  { name: 'Books & Education', icon: 'book', children: ['Books', 'Textbooks & Courses', 'Stationery'] },
  { name: 'Animals', icon: 'paw', children: ['Birds', 'Cats', 'Dogs', 'Livestock', 'Pet Food & Accessories'] },
  { name: 'Business & Industrial', icon: 'factory', children: ['Machinery & Tools', 'Agriculture', 'Wholesale Lots', 'Industrial Supplies'] },
  { name: 'Services', icon: 'wrench', children: ['Home Services', 'Education & Tutoring', 'Events & Catering', 'Travel & Visa', 'Other Services'] },
  { name: 'Other', icon: 'grid', children: [] },
];
