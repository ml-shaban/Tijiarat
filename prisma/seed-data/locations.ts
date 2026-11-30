export interface CitySeed { name: string; lat?: number; lng?: number; areas?: string[] }
export interface ProvinceSeed { name: string; cities: CitySeed[] }

export const PROVINCES: ProvinceSeed[] = [
  {
    name: 'Punjab',
    cities: [
      { name: 'Lahore', lat: 31.5204, lng: 74.3587, areas: ['DHA', 'Gulberg', 'Johar Town', 'Model Town', 'Bahria Town', 'Iqbal Town', 'Wapda Town', 'Samanabad', 'Garden Town', 'Faisal Town', 'Township', 'Cantt', 'Shadman', 'Raiwind Road'] },
      { name: 'Faisalabad', lat: 31.4504, lng: 73.135 }, { name: 'Rawalpindi', lat: 33.5651, lng: 73.0169, areas: ['Saddar', 'Bahria Town', 'Satellite Town', 'Chaklala', 'Westridge', 'Commercial Market', 'DHA', 'Gulzar-e-Quaid'] },
      { name: 'Multan', lat: 30.1575, lng: 71.5249 }, { name: 'Gujranwala', lat: 32.1877, lng: 74.1945 }, { name: 'Sialkot', lat: 32.4945, lng: 74.5229 },
      { name: 'Bahawalpur', lat: 29.3956, lng: 71.6836 }, { name: 'Sargodha', lat: 32.0836, lng: 72.6711 }, { name: 'Sheikhupura', lat: 31.7167, lng: 73.985 },
      { name: 'Gujrat', lat: 32.5742, lng: 74.0754 }, { name: 'Jhelum', lat: 32.9425, lng: 73.7257 }, { name: 'Rahim Yar Khan', lat: 28.4202, lng: 70.2952 },
      { name: 'Sahiwal', lat: 30.6682, lng: 73.1114 }, { name: 'Okara', lat: 30.8081, lng: 73.4534 }, { name: 'Kasur', lat: 31.1156, lng: 74.4467 }, { name: 'Dera Ghazi Khan', lat: 30.0489, lng: 70.6455 },
    ],
  },
  {
    name: 'Sindh',
    cities: [
      { name: 'Karachi', lat: 24.8607, lng: 67.0011, areas: ['DHA', 'Clifton', 'Gulshan-e-Iqbal', 'North Nazimabad', 'Gulistan-e-Johar', 'Saddar', 'PECHS', 'Malir', 'Bahria Town', 'North Karachi', 'Korangi', 'Federal B Area', 'Nazimabad', 'Scheme 33'] },
      { name: 'Hyderabad', lat: 25.396, lng: 68.3578 }, { name: 'Sukkur', lat: 27.7052, lng: 68.8574 }, { name: 'Larkana', lat: 27.5589, lng: 68.2123 },
      { name: 'Nawabshah', lat: 26.2483, lng: 68.4096 }, { name: 'Mirpur Khas', lat: 25.5276, lng: 69.0111 }, { name: 'Jacobabad', lat: 28.2769, lng: 68.4514 },
    ],
  },
  {
    name: 'Khyber Pakhtunkhwa',
    cities: [
      { name: 'Peshawar', lat: 34.0151, lng: 71.5249, areas: ['Hayatabad', 'University Town', 'Saddar', 'Gulbahar', 'Ring Road', 'Warsak Road'] },
      { name: 'Mardan', lat: 34.1986, lng: 72.0404 }, { name: 'Abbottabad', lat: 34.1688, lng: 73.2215 }, { name: 'Swat (Mingora)', lat: 34.7717, lng: 72.3602 },
      { name: 'Kohat', lat: 33.5869, lng: 71.4414 }, { name: 'Mansehra', lat: 34.3333, lng: 73.2 }, { name: 'Dera Ismail Khan', lat: 31.8313, lng: 70.9017 }, { name: 'Bannu', lat: 32.9889, lng: 70.6056 },
    ],
  },
  { name: 'Balochistan', cities: [{ name: 'Quetta', lat: 30.1798, lng: 66.975, areas: ['Satellite Town', 'Jinnah Town', 'Brewery Road', 'Airport Road'] }, { name: 'Gwadar', lat: 25.1216, lng: 62.3254 }, { name: 'Turbat', lat: 26.0012, lng: 63.0544 }, { name: 'Khuzdar', lat: 27.8, lng: 66.6167 }, { name: 'Chaman', lat: 30.9211, lng: 66.4597 }] },
  {
    name: 'Islamabad Capital Territory',
    cities: [{ name: 'Islamabad', lat: 33.6844, lng: 73.0479, areas: ['F-6', 'F-7', 'F-8', 'F-10', 'F-11', 'G-9', 'G-10', 'G-11', 'G-13', 'H-13', 'I-8', 'I-10', 'E-11', 'D-12', 'B-17', 'Bahria Town', 'DHA', 'Gulberg Greens', 'Blue Area', 'Bani Gala', 'PWD', 'Top City'] }],
  },
  { name: 'Gilgit-Baltistan', cities: [{ name: 'Gilgit', lat: 35.9208, lng: 74.3144 }, { name: 'Skardu', lat: 35.2971, lng: 75.6333 }, { name: 'Hunza', lat: 36.3167, lng: 74.65 }, { name: 'Chilas', lat: 35.4128, lng: 74.0958 }] },
  { name: 'Azad Jammu and Kashmir', cities: [{ name: 'Muzaffarabad', lat: 34.37, lng: 73.4711 }, { name: 'Mirpur', lat: 33.1478, lng: 73.7519 }, { name: 'Rawalakot', lat: 33.8578, lng: 73.7631 }, { name: 'Kotli', lat: 33.5186, lng: 73.9022 }, { name: 'Bagh', lat: 33.9811, lng: 73.7761 }] },
];
