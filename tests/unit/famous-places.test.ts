// The shipped place list against well-known spots: the names a person would expect on their photos.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { nearestPlace, parsePlaces } from '../../src/core/places'

const index = parsePlaces(gunzipSync(new Uint8Array(readFileSync('public/places/places.bin.gz'))))

/** Spot, latitude, longitude, and the names that are right; "None" stands for no name. */
const SPOTS: [string, number, number, RegExp][] = [
  ['Golden Gate', 37.8199, -122.4783, /^(San Francisco)$/],
  ['Fishermans Wharf', 37.808, -122.4177, /^(San Francisco)$/],
  ['Sausalito', 37.859, -122.485, /^(Sausalito)$/],
  ['Eiffel', 48.8584, 2.2945, /^(Paris)$/],
  ['Louvre', 48.8606, 2.3376, /^(Paris)$/],
  ['Montmartre', 48.8867, 2.3431, /^(Paris)$/],
  ['Versailles', 48.8049, 2.1204, /^(Versailles)$/],
  ['Thamel', 27.7154, 85.3123, /^(Kathmandu)$/],
  ['Boudha', 27.7215, 85.362, /^(Kathmandu)$/],
  ['Swayambhu', 27.7149, 85.2904, /^(Kathmandu)$/],
  ['Pashupati', 27.7105, 85.3487, /^(Kathmandu)$/],
  ['Bhaktapur', 27.672, 85.428, /^(Bhaktapur)$/],
  ['Bhaktapur, 1 km west of the centre', 27.673, 85.4199, /^(Bhaktapur)$/],
  ['Patan Durbar', 27.6727, 85.325, /^(Pātan|Lalitpur)$/],
  ['Nagarkot', 27.7154, 85.5204, /^(Nagarkot)$/],
  ['Dhulikhel', 27.622, 85.5428, /^(Dhulikhel)$/],
  ['Pokhara Lakeside', 28.2096, 83.9586, /^(Pokhara)$/],
  ['Sarangkot', 28.2439, 83.9486, /^(Pokhara|Sarangkot)$/],
  ['Sauraha', 27.5747, 84.4936, /^(Sauraha|Bharatpur|Ratnanagar)$/],
  ['Namche', 27.8069, 86.714, /^(Namche.*)$/],
  ['Ghandruk', 28.3766, 83.8066, /^(Ghāndruk|Ghandruk|None)$/],
  ['Kalinchowk', 27.7583, 86.0333, /^(Charikot|Kalinchowk|None)$/],
  ['Dhunche', 28.1094, 85.2972, /^(Dhunche|None)$/],
  ['Janakpur', 26.7304, 85.9257, /^(Janakpur.*)$/],
  ['Big Ben', 51.5007, -0.1246, /^(London)$/],
  ['Tower Bridge', 51.5055, -0.0754, /^(London)$/],
  ['Greenwich', 51.4769, -0.0005, /^(London|Greenwich)$/],
  ['Stonehenge', 51.1789, -1.8262, /^(Amesbury)$/],
  ['Windsor', 51.4839, -0.6044, /^(Windsor)$/],
  ['Times Sq', 40.758, -73.9855, /^(New York City|Manhattan)$/],
  ['Brooklyn Br', 40.7061, -73.9969, /^(New York City|Brooklyn|Manhattan)$/],
  ['Statue Lib', 40.6892, -74.0445, /^(New York City|Jersey City|Manhattan)$/],
  ['Colosseum', 41.8902, 12.4922, /^(Rome)$/],
  ['Vatican', 41.9022, 12.4539, /^(Rome|Vatican City)$/],
  ['Venice', 45.4341, 12.3388, /^(Venice)$/],
  ['Shibuya', 35.6595, 139.7005, /^(Tokyo|Shibuya)$/],
  ['Asakusa', 35.7148, 139.7967, /^(Tokyo)$/],
  ['Fushimi', 34.9671, 135.7727, /^(Kyoto)$/],
  ['Gateway India', 18.922, 72.8347, /^(Mumbai)$/],
  ['Bandra', 19.0544, 72.8203, /^(Mumbai)$/],
  ['Taj Mahal', 27.1751, 78.0421, /^(Agra)$/],
  ['India Gate', 28.6129, 77.2295, /^(New Delhi|Delhi)$/],
  ['Red Fort', 28.6562, 77.241, /^(Delhi|New Delhi)$/],
  ['Baga', 15.5553, 73.7517, /^(Baga|Calangute)$/],
  ['Munnar', 10.0889, 77.0595, /^(Munnar)$/],
  ['Amber Fort', 26.9855, 75.8513, /^(Jaipur|Amer.*|Amber)$/],
  ['Leh', 34.1526, 77.5771, /^(Leh)$/],
  ['Alhambra', 37.1761, -3.5881, /^(Granada)$/],
  ['Sagrada', 41.4036, 2.1744, /^(Barcelona)$/],
  ['Hollywood sign', 34.1341, -118.3215, /^(Los Angeles|Hollywood)$/],
  ['Santa Monica', 34.01, -118.4962, /^(Santa Monica)$/],
  ['Bondi', -33.8908, 151.2743, /^(Sydney|Bondi.*)$/],
  ['Opera', -33.8568, 151.2153, /^(Sydney)$/],
  ['Zurich', 47.3717, 8.5423, /^(Zürich)$/],
  ['Ubud', -8.5069, 115.2625, /^(Ubud)$/],
  ['Burj', 25.1972, 55.2744, /^(Dubai)$/],
  ['Sintra', 38.7876, -9.3907, /^(Sintra)$/],
  ['Table Mt', -33.9628, 18.4098, /^(Cape Town)$/],
  ['Potsdam', 52.4042, 13.0385, /^(Potsdam)$/],
  ['Brandenburg', 52.5163, 13.3777, /^(Berlin)$/],
]

/** Wrong or missing because of the data itself. Listed with what they give, so an improvement shows up here. */
const KNOWN_MISSES: [string, number, number, string | null][] = [
  ['Lumbini', 27.4696, 83.2758, null], // not in cities500
  ['Lukla', 27.6869, 86.7298, null], // not in cities500
  ['Fort Kochi', 9.9658, 76.2421, 'Kanayannur'], // the district's own row outweighs Kochi
]

describe('the shipped place list', () => {
  it.each(SPOTS)('names %s', (_spot, lat, lon, expected) => {
    expect(nearestPlace(index, lat, lon) ?? 'None').toMatch(expected)
  })

  it.each(KNOWN_MISSES)('still misses %s', (_spot, lat, lon, given) => {
    expect(nearestPlace(index, lat, lon)).toBe(given)
  })
})
