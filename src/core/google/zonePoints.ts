// Places whose time zone is known, for telling the zone of any other by the nearest (see ./zones): a zone's name, then the
// latitude and longitude of its places. The first of each is from the tz database's zone.tab (public domain); the rest
// were put in by hand where the nearest of those keeps other time. Xinjiang is under Shanghai, the time clocks show there.
export const ZONE_POINTS = `Africa/Abidjan 5.3 -4 9.5 -5.6
Africa/Accra 5.5 -0.2 5.6 -0.2 9.4 -0.9
Africa/Addis_Ababa 9 38.7 11.6 37.4 14.1 38.7 9.3 42.1 6 37.6 8.2 34.6
Africa/Algiers 36.8 3 36.8 3.1 35.7 -0.6 36.4 6.6 22.8 5.5 36.9 7.8 31.6 -2.2 24.6 9.5 32.5 3.7 27.9 -0.3
Africa/Asmara 15.3 38.9
Africa/Bamako 12.7 -8 16.8 -3 12.6 -8 14.5 -4.2
Africa/Bangui 4.4 18.6
Africa/Banjul 13.5 -16.6
Africa/Bissau 11.8 -15.6
Africa/Blantyre -15.8 35 -11.5 34 -14 34.8
Africa/Brazzaville -4.3 15.3
Africa/Bujumbura -3.4 29.4
Africa/Cairo 30.1 31.2 30 31.2 24.1 32.9 25.7 32.6 27.3 33.8 27.9 34.3 28.5 34.5 31.4 27.2 29.2 25.5 31.1 33.8 29.5 34.9 22.3 31.6 25.1 34.9
Africa/Casablanca 33.6 -7.6 31.6 -8 34 -5 35.2 -3.9 34.7 -1.9 35.8 -5.8 35.2 -5.3 31.1 -4 30.4 -9.6 30.9 -6.9 23.7 -15.9 35.2 -2.9
Africa/Ceuta 35.9 -5.3
Africa/Conakry 9.5 -13.7
Africa/Dakar 14.7 -17.4
Africa/Dar_es_Salaam -6.8 39.3 -3.4 36.7 -3.4 37.3 -6.2 39.2 -2.5 32.9 -4.9 29.7 -2.3 34.8 -8.9 33.5 -10.3 40.2 -8.9 36
Africa/Djibouti 11.6 43.1
Africa/Douala 4 9.7 10.6 14.3 7.3 13.6
Africa/El_Aaiun 27.1 -13.2
Africa/Freetown 8.5 -13.2
Africa/Gaborone -24.6 25.9
Africa/Harare -17.8 31.1 -17.9 25.8 -20.2 28.6 -18.9 32.6
Africa/Johannesburg -26.2 28 -33.9 18.4 -29.9 31 -24 31.5 -28.7 20.6 -28.4 21.3 -29.7 17.9 -23 29.9
Africa/Juba 4.8 31.6 4.9 31.6 9.5 31.7
Africa/Kampala 0.3 32.4 0.3 32.6 -0.6 30.7 2.8 32.3 0.7 30.3 -1.2 29.9
Africa/Khartoum 15.6 32.5 21.8 31.3 19.6 37.2
Africa/Kigali -1.9 30.1 -1.5 29.6 -2.6 29
Africa/Kinshasa -4.3 15.3 0 18.3 -5 18.8
Africa/Lagos 6.5 3.4 12 8.5 13.1 13.2 9.1 7.5 13.1 5.2
Africa/Libreville 0.4 9.4
Africa/Lome 6.1 1.2 9.6 1.1
Africa/Luanda -8.8 13.2 -14.9 13.5 -12.4 16.9 -9.5 20.4
Africa/Lubumbashi -11.7 27.5 -1.7 29.2 0.5 25.2 -2.5 28.9 -5.9 29.2 -5.9 22.4 0.1 29.3
Africa/Lusaka -15.4 28.3 -17.9 25.9 -10.2 31.2 -13.1 31.8
Africa/Malabo 3.8 8.8
Africa/Maputo -26 32.6 -19.8 34.9 -15.1 39.3 -13 40.5 -22 35.3
Africa/Maseru -29.5 27.5
Africa/Mbabane -26.3 31.1
Africa/Mogadishu 2.1 45.4
Africa/Monrovia 6.3 -10.8
Africa/Nairobi -1.3 36.8 -4 39.7 3.1 35.6 -0.1 34.8 -2.7 38 3.9 41.9
Africa/Ndjamena 12.1 15.1 12.1 15 19.5 20
Africa/Niamey 13.5 2.1 17 8 13.5 7.1
Africa/Nouakchott 18.1 -15.9
Africa/Ouagadougou 12.4 -1.5
Africa/Porto-Novo 6.5 2.6 6.4 2.4 11.3 2.4 9.3 2.6
Africa/Sao_Tome 0.3 6.7
Africa/Tripoli 32.9 13.2 32.1 20.1 27 14.4 30.1 9.5 32.8 22 25 10.2
Africa/Tunis 36.8 10.2 33.9 10.1 33.8 10.9 32.3 10.4 33.9 8.1 35.8 10.6
Africa/Windhoek -22.6 17.1 -17.9 19.8 -17.5 24.3 -22.7 14.5 -26.6 15.2 -28.2 17.5 -17.5 14
America/Adak 51.9 -176.7
America/Anchorage 61.2 -149.9 64.8 -147.7 71.3 -156.8 70.2 -148.5 68.1 -145.5 64.5 -165.4 60.8 -161.8 59 -158.5 57.8 -152.4 55.2 -162.7 53.9 -166.5 57.1 -170.3 61.1 -146.3 62.1 -142 66.9 -151.5 58.3 -134.4 55.3 -131.6 63.3 -143 60.6 -145.7 66.9 -162.6
America/Anguilla 18.2 -63.1
America/Antigua 17.1 -61.8
America/Araguaina -7.2 -48.2
America/Argentina/Buenos_Aires -34.6 -58.5 -34.6 -58.4 -31.4 -64.2 -32.9 -68.8 -31.5 -68.5 -41.1 -71.3 -38.9 -68.1 -27.5 -58.8 -25.7 -54.5 -27.4 -55.9 -24.8 -65.4 -50.3 -72.3 -49.3 -72.9 -51.6 -69.2 -54.8 -68.3 -42.8 -65 -46.4 -67.5 -26.2 -58.2 -22.1 -65.6 -43.2 -71.3 -34.6 -68.3
America/Argentina/Catamarca -28.5 -65.8
America/Argentina/Cordoba -31.4 -64.2
America/Argentina/Jujuy -24.2 -65.3
America/Argentina/La_Rioja -29.4 -66.8
America/Argentina/Mendoza -32.9 -68.8
America/Argentina/Rio_Gallegos -51.6 -69.2
America/Argentina/Salta -24.8 -65.4
America/Argentina/San_Juan -31.5 -68.5
America/Argentina/San_Luis -33.3 -66.3
America/Argentina/Tucuman -26.8 -65.2
America/Argentina/Ushuaia -54.8 -68.3
America/Aruba 12.5 -70
America/Asuncion -25.3 -57.7 -25.3 -57.6 -25.5 -54.7 -22.4 -60
America/Atikokan 48.8 -91.6
America/Bahia -13 -38.5 -14.8 -39 -12.1 -45 -16.4 -39.1
America/Bahia_Banderas 20.8 -105.2
America/Barbados 13.1 -59.6
America/Belem -1.4 -48.5
America/Belize 17.5 -88.2 17.3 -88.2
America/Blanc-Sablon 51.4 -57.1
America/Boa_Vista 2.8 -60.7
America/Bogota 4.6 -74.1 4.7 -74.1 10.4 -75.5 6.2 -75.6 3.4 -76.5 11.2 -74.2 1.2 -77.3 -4.2 -69.9 7.9 -72.5
America/Boise 43.6 -116.2
America/Cambridge_Bay 69.1 -105.1
America/Campo_Grande -20.4 -54.6 -20.5 -54.6 -19 -57.7 -22.2 -54.8 -21.1 -56.5
America/Cancun 21.1 -86.8 21.2 -86.9 20.2 -87.5 18.5 -88.3
America/Caracas 10.5 -66.9 10.6 -71.6 7.8 -72.2 7.2 -70.7 8.6 -71.1 6 -67.4 8.3 -62.7 4.6 -61.1
America/Cayenne 4.9 -52.3
America/Cayman 19.3 -81.4
America/Chicago 41.9 -87.7 41.9 -87.6 34.7 -92.3 36.4 -94.2 35.1 -90 39.1 -94.6 38.6 -90.2 37.8 -100 39.6 -97.7 41.3 -96 35.5 -97.5 35.2 -101.8 33.6 -101.9 32.8 -96.8 31.9 -102.1 29.4 -98.5 27.5 -99.5 29.8 -95.4 30 -90 30.7 -88.1 33.2 -86.8 34.7 -86.6 32.4 -86.3 30.4 -87.2 36.2 -86.8 37.8 -87.2 45 -93.3 46.8 -92.1 47.5 -94.9 48.6 -93.4 46.9 -96.8 43.5 -96.7 44.4 -100.3 41.1 -100.8 43 -89.4 44.5 -88 46.5 -90.5 41.6 -93.6 48.2 -101.3 32.5 -93.7
America/Chihuahua 28.6 -106.1
America/Ciudad_Juarez 31.7 -106.5
America/Costa_Rica 9.9 -84.1 8.6 -83.2 9.7 -82.8
America/Coyhaique -45.6 -72.1
America/Creston 49.1 -116.5
America/Cuiaba -15.6 -56.1 -15.9 -52.3
America/Curacao 12.2 -69
America/Danmarkshavn 76.8 -18.7
America/Dawson 64.1 -139.4
America/Dawson_Creek 55.8 -120.2
America/Denver 39.7 -105 38.5 -106 37.3 -107.9 39.1 -108.6 40.8 -111.9 37.7 -113.1 37 -112.5 38.6 -109.5 40.5 -109.5 41.1 -104.8 44.5 -109.1 43.5 -110.8 44.8 -107 42.9 -106.3 45.8 -108.5 47.5 -111.3 46.9 -114 48.2 -114.3 48.6 -113 46 -112.5 48.2 -106.6 46.4 -105.8 47.1 -104.7 44.1 -103.2 41.9 -103.7 35.1 -106.6 35.5 -108.7 32.3 -106.8 31.8 -106.5 36.8 -105 43.6 -116.2 42.6 -114.5 43.5 -112 33.4 -104.5 45.2 -113.9 36.9 -110.1
America/Detroit 42.3 -83
America/Dominica 15.3 -61.4
America/Edmonton 53.5 -113.5 51 -114.1 51.2 -115.6 49.7 -112.8 50 -110.7 56.7 -111.4 58.5 -117.1 55.2 -118.8 52.9 -118.1 49.5 -115.8 53.3 -110 62.5 -114.4 60 -111.9 61.9 -121.3 69.1 -105
America/Eirunepe -6.7 -69.9
America/El_Salvador 13.7 -89.2
America/Fort_Nelson 58.8 -122.7
America/Fortaleza -3.7 -38.5
America/Glace_Bay 46.2 -60
America/Goose_Bay 53.3 -60.4
America/Grand_Turk 21.5 -71.1
America/Grenada 12.1 -61.8
America/Guadeloupe 16.2 -61.5
America/Guatemala 14.6 -90.5 16.9 -89.9
America/Guayaquil -2.2 -79.8 -2.2 -79.9 -0.2 -78.5 -4 -79.2 0.8 -77.7 -2.3 -78.1 -1 -80.7
America/Guyana 6.8 -58.2
America/Halifax 44.6 -63.6 46.2 -63.1 46.1 -60.2 45.3 -66.1 47.4 -61.8 53.3 -60.4 52.9 -66.9
America/Havana 23.1 -82.4 21.4 -77.9 20.1 -75.2 20.9 -76.3
America/Hermosillo 29.1 -111 27.9 -110.9 31.3 -113.5
America/Indiana/Indianapolis 39.8 -86.2
America/Indiana/Knox 41.3 -86.6
America/Indiana/Marengo 38.4 -86.3
America/Indiana/Petersburg 38.5 -87.3
America/Indiana/Tell_City 38 -86.8
America/Indiana/Vevay 38.7 -85.1
America/Indiana/Vincennes 38.7 -87.5
America/Indiana/Winamac 41.1 -86.6
America/Inuvik 68.3 -133.7
America/Iqaluit 63.7 -68.5 72.7 -78 73 -85.2
America/Jamaica 18 -76.8
America/Juneau 58.3 -134.4
America/Kentucky/Louisville 38.3 -85.8
America/Kentucky/Monticello 36.8 -84.8
America/Kralendijk 12.2 -68.3
America/La_Paz -16.5 -68.2 -16.5 -68.1 -17.8 -63.2 -21.5 -64.8 -20.1 -67.5 -19 -65.3 -22 -63.7 -14.8 -64.9
America/Lima -12.1 -77 -12 -77 -13.5 -72 -16.4 -71.5 -15.8 -70 -18 -70.2 -3.7 -73.2 -8.1 -79 -4.6 -81.2 -12.6 -69.2
America/Los_Angeles 34.1 -118.2 32.7 -117.2 37.8 -122.4 38.6 -121.5 39.5 -119.8 36.2 -115.1 40.8 -115.8 41.5 -120.5 40.9 -124.1 41.8 -124.2 42.3 -122.9 44.1 -121.3 45.5 -122.7 45.7 -118.8 46.6 -120.5 47.6 -122.3 47.7 -117.4 46.4 -117 48.3 -116.6 47.5 -115.9 36.6 -118.1 43.6 -119.1 32.8 -115.6 34.8 -114.6
America/Lower_Princes 18.1 -63
America/Maceio -9.7 -35.7
America/Managua 12.2 -86.3
America/Manaus -3.1 -60 0.8 -60.7
America/Marigot 18.1 -63.1
America/Martinique 14.6 -61.1
America/Matamoros 25.8 -97.5
America/Mazatlan 23.2 -106.4 24.1 -110.3 22.9 -109.9 24.8 -107.4 26 -111.3
America/Menominee 45.1 -87.6
America/Merida 21 -89.6
America/Metlakatla 55.1 -131.6
America/Mexico_City 19.4 -99.2 19.4 -99.1 20.7 -103.4 25.7 -100.3 16.9 -99.9 17.1 -96.7 16.8 -93.1 28.6 -106.1 20.7 -105.3 22.2 -101 24 -104.7 18 -92.9
America/Miquelon 47 -56.3
America/Moncton 46.1 -64.8
America/Monterrey 25.7 -100.3
America/Montevideo -34.9 -56.2 -31.4 -58 -34 -53.5 -34.5 -57.8 -30.9 -55.5
America/Montserrat 16.7 -62.2
America/Nassau 25.1 -77.3
America/New_York 40.7 -74 42.4 -71.1 43.7 -70.3 44.8 -68.8 46.7 -68 44.5 -73.2 38.9 -77 40.4 -80 41.5 -81.7 40 -83 39.1 -84.5 42.3 -83 43 -85.7 44.8 -85.6 46.5 -84.4 46.5 -87.4 39.8 -86.2 41.7 -86.2 41.1 -85.1 38.3 -85.8 36 -83.9 35 -85.3 33.7 -84.4 32.5 -84.9 30.4 -84.3 30.3 -81.7 27.9 -82.5 25.8 -80.2 35.2 -80.8 37.5 -77.4 38.4 -81.6 43 -78.9 34 -81
America/Nome 64.5 -165.4
America/Noronha -3.9 -32.4
America/North_Dakota/Beulah 47.3 -101.8
America/North_Dakota/Center 47.1 -101.3
America/North_Dakota/New_Salem 46.8 -101.4
America/Nuuk 64.2 -51.7 69.2 -51.1 61 -46 66.9 -50.7
America/Ojinaga 29.6 -104.4
America/Panama 9 -79.5 9.4 -82.2 8.4 -82.4
America/Paramaribo 5.8 -55.2
America/Phoenix 33.4 -112.1 32.2 -111 35.2 -111.7 36.1 -112.1 32.7 -114.6 34.5 -114.4 31.5 -110
America/Port-au-Prince 18.5 -72.3
America/Port_of_Spain 10.7 -61.5
America/Porto_Velho -8.8 -63.9
America/Puerto_Rico 18.5 -66.1
America/Punta_Arenas -53.1 -70.9 -53.2 -70.9 -51.7 -72.5 -51 -73
America/Rankin_Inlet 62.8 -92.1 61.1 -94 64.3 -96 68.6 -95.9
America/Recife -8.1 -34.9
America/Regina 50.4 -104.7 50.4 -104.6 52.1 -106.7 49.1 -102.9 53.2 -105.8 54.1 -108.4 50.3 -107.8
America/Resolute 74.7 -94.8
America/Rio_Branco -10 -67.8
America/Santarem -2.4 -54.9
America/Santiago -33.5 -70.7 -33.4 -70.7 -22.9 -68.2 -23.6 -70.4 -20.2 -70.1 -18.5 -70.3 -29.9 -71.2 -39.8 -73.2 -41.5 -72.9 -27.1 -70.8 -45.6 -72.1 -36.8 -73.1
America/Santo_Domingo 18.5 -69.9 18.6 -68.4 19.8 -70.7
America/Sao_Paulo -23.5 -46.6 -23.6 -46.6 -22.9 -43.2 -15.8 -47.9 -16.7 -49.3 -23.4 -51.9 -25.6 -54.6 -29.7 -53.8 -29.8 -57.1 -30 -51.2 -27.6 -48.5 -21.2 -50.4 -19.9 -43.9 -18.9 -48.3 -20.3 -40.3
America/Scoresbysund 70.5 -22
America/Sitka 57.2 -135.3
America/St_Barthelemy 17.9 -62.9
America/St_Johns 47.6 -52.7 49.2 -57.4 48.6 -59 50.7 -56.1 51.5 -55.6 48.9 -54.6 52.3 -55.8
America/St_Kitts 17.3 -62.7
America/St_Lucia 14 -61
America/St_Thomas 18.4 -64.9
America/St_Vincent 13.2 -61.2
America/Swift_Current 50.3 -107.8
America/Tegucigalpa 14.1 -87.2
America/Thule 76.6 -68.8
America/Tijuana 32.5 -117 31.9 -116.6 30 -115
America/Toronto 43.6 -79.4 45.5 -73.6 46.8 -71.2 48.4 -71.1 49.2 -68.2 48.5 -67.4 48.8 -64.5 50.2 -66.4 58.1 -68.4 60.8 -78.1 46.5 -84.3 48.4 -89.2 46.5 -81 49.4 -82.4 45.4 -75.7 51.3 -80.6 43.7 -79.4 49.7 -87 48.1 -77.8 53.8 -77.6 48.4 -82.3
America/Tortola 18.4 -64.6
America/Vancouver 49.3 -123.1 48.4 -123.4 50.1 -122.9 49.9 -119.5 50.7 -120.3 49.3 -117.7 52.1 -119.3 53.9 -122.8 54.3 -130.3 54.8 -127.2 52.4 -127.7 53.3 -132.1 51 -118.2 58.4 -130
America/Whitehorse 60.7 -135.1 60.1 -128.8 64.1 -139.4
America/Winnipeg 49.9 -97.2 49.9 -97.1 53.8 -101.2 55.7 -97.9 58.8 -94.2 49.8 -94.5 49.8 -92.8 51.1 -100.1 49.8 -99.9 54.8 -101.9
America/Yakutat 59.5 -139.7
Antarctica/Casey -66.3 110.5
Antarctica/Davis -68.6 78
Antarctica/DumontDUrville -66.7 140
Antarctica/Macquarie -54.5 158.9
Antarctica/Mawson -67.6 62.9
Antarctica/McMurdo -77.8 166.6
Antarctica/Palmer -64.8 -64.1
Antarctica/Rothera -67.6 -68.1
Antarctica/Syowa -69 39.6
Antarctica/Troll -72 2.5
Antarctica/Vostok -78.4 106.9
Arctic/Longyearbyen 78 16
Asia/Aden 12.8 45.2
Asia/Almaty 43.2 77 43.2 76.9 51.1 71.4 42.3 69.6 43.7 51.2 47.1 51.9 50.3 57.2 50 82.6 49.8 73.1 54.9 69.2
Asia/Amman 31.9 35.9 32 35.9 29.6 35.3 29.5 35 30.3 35.5
Asia/Anadyr 64.8 177.5
Asia/Aqtau 44.5 50.3
Asia/Aqtobe 50.3 57.2
Asia/Ashgabat 38 58.4 37.6 61.8 39.1 63.6 41.8 60 40 53 42.1 59.1
Asia/Atyrau 47.1 51.9
Asia/Baghdad 33.4 44.4 33.3 44.4 36.2 44 36.3 43.1 30.5 47.8 35.6 45.4
Asia/Bahrain 26.4 50.6
Asia/Baku 40.4 49.9 39.2 45.4
Asia/Bangkok 13.8 100.5 18.8 99 19.9 99.8 7.9 98.4 7 100.5 9.5 100.1 15.2 104.9 17.4 102.8 16.7 98.6 11.8 99.8 14.9 102
Asia/Barnaul 53.4 83.8
Asia/Beirut 33.9 35.5 34.4 35.9
Asia/Bishkek 42.9 74.6 40.5 72.8 42.5 78.4 41.4 76
Asia/Brunei 4.9 114.9
Asia/Chita 52 113.5
Asia/Colombo 6.9 79.8
Asia/Damascus 33.5 36.3 36.2 37.2 35.5 35.8 35.3 40.1
Asia/Dhaka 23.7 90.4 23.8 90.4 24.9 91.9 21.4 92 22.5 89.6 25.7 89.2 24.4 88.6 22.4 91.8
Asia/Dili -8.6 125.6
Asia/Dubai 25.3 55.3 25.2 55.3 25.8 56 24.2 55.7 24.5 54.4
Asia/Dushanbe 38.6 68.8 37.5 71.6 38.2 74
Asia/Famagusta 35.1 34 35.3 33.4
Asia/Gaza 31.5 34.5
Asia/Hebron 31.5 35.1
Asia/Ho_Chi_Minh 10.8 106.7 21 105.8 22.3 103.8 20.9 107 16.1 108.2 12.2 109.2 11.9 108.4 10.2 104 17.5 106.6 21.4 103
Asia/Hong_Kong 22.3 114.2
Asia/Hovd 48 91.7 48 91.6 49 90
Asia/Irkutsk 52.3 104.3 51.8 107.6 56.2 101.6
Asia/Jakarta -6.2 106.8 3.6 98.7 5.5 95.3 1.7 101.4 -0.9 100.4 0.5 101.4 -3 104.8 -7.8 110.4 -7.3 112.7 -8.2 114.4 0 109.3 1.1 104 -5.4 105.3 -2.7 111.6 2.6 98.8
Asia/Jayapura -2.5 140.7 -3.7 128.2 -0.9 131.3 0.8 127.4 -4.5 136.9 -8.5 140.4
Asia/Jerusalem 31.8 35.2 32.1 34.8 32.8 35 29.6 34.9 33 35.5
Asia/Kabul 34.5 69.2 34.4 62.2 31.6 65.7 36.7 67.1 34.4 70.5 34.8 67.8 36.7 71
Asia/Kamchatka 53 158.7 53 158.6
Asia/Karachi 24.9 67 31.5 74.3 33.7 73.2 30.2 71.5 30.2 67 34 71.5 35.9 74.3 36.3 74.7 35.3 75.6 35.9 71.8 28.4 68.3 27.7 68.8 25.1 62.3 32.5 74.5
Asia/Kathmandu 27.7 85.3 28.2 84 28 81.6 29.3 82.2 28.7 80.6 27.5 83.5 26.5 87.3 26.9 85.9 27.8 86.7 27.4 87.7 28.8 83.7 29.8 81.8 27 84.9
Asia/Khandyga 62.7 135.6
Asia/Kolkata 22.5 88.4 28.6 77.2 34.1 74.8 34.2 77.6 32.7 74.9 31.6 74.9 31.1 77.2 32.2 77.2 30.3 78.1 29.4 79.5 26.8 80.9 25.3 83 25.6 85.1 26.8 83.4 29.6 80.2 27.2 78 26.9 75.8 26.9 70.9 28 73.3 24.6 73.7 23 72.6 23.3 69.7 22.3 70.8 21.2 72.8 19.1 72.9 15.5 73.8 17.4 78.5 13 77.6 13.1 80.3 11 77 9.9 76.3 9.9 78.1 8.5 77 8.1 77.5 9.3 79.3 10.8 79.8 17.7 83.3 20.3 85.8 23.2 77.4 21.1 79.1 21.3 81.6 23.4 85.3 22.6 88.4 26.7 88.4 27.3 88.6 26.1 91.7 27.6 91.9 25.6 91.9 23.8 91.3 24.8 93.9 25.7 94.1 27.5 95 27.5 97 11.7 92.7 10.6 72.6 27.1 84 26.1 87.5 30.7 79.5
Asia/Krasnoyarsk 56 92.8 51.7 94.4
Asia/Kuala_Lumpur 3.2 101.7 3.1 101.7 5.4 100.3 6.1 100.4 1.5 103.7 4.3 113 6.1 102.3 6.3 99.8 5.3 103.1
Asia/Kuching 1.6 110.3 6 116.1 4.4 114 4.4 117.9 3.2 113 5.8 118.1
Asia/Kuwait 29.3 48
Asia/Macau 22.2 113.5
Asia/Magadan 59.6 150.8
Asia/Makassar -5.1 119.4 -8.7 115.2 -8.5 119.9 -3.3 114.6 -1.3 116.8 1.5 124.8 -10.2 123.6 -3 120.2 -8.6 116.1 0.5 123.1 3.3 117.6 -4 122.5 -0.9 119.9 -8.6 121.7
Asia/Manila 14.6 121 9.8 118.7 11.2 119.4 12 120.2 5 119.8 7.1 125.6 20.4 122 18.2 120.6 6.9 122.1
Asia/Muscat 23.6 58.6 23.6 58.4 17 54.1 26.2 56.3 22.6 59.5
Asia/Nicosia 35.2 33.4 34.7 33 34.8 32.4
Asia/Novokuznetsk 53.8 87.1
Asia/Novosibirsk 55 82.9 53.3 83.8 56.5 85 51.9 85.9 55.4 86.1 69.4 88.2
Asia/Omsk 55 73.4
Asia/Oral 51.2 51.4
Asia/Phnom_Penh 11.6 104.9 13.4 103.9 10.6 103.5
Asia/Pontianak -0 109.3
Asia/Pyongyang 39 125.8 41.8 129.8 40.1 124.5
Asia/Qatar 25.3 51.5
Asia/Qostanay 53.2 63.6
Asia/Qyzylorda 44.8 65.5
Asia/Riyadh 24.6 46.7 24.7 46.7 21.5 39.2 24.5 39.6 26.4 50.1 28.4 36.6 18.2 42.5 26.6 37.9 30 40.2
Asia/Sakhalin 47 142.7
Asia/Samarkand 39.7 66.8
Asia/Seoul 37.5 127 37.6 127 35.2 129.1 33.5 126.5 38.2 128.6 34.8 126.4 37.5 130.9
Asia/Shanghai 31.2 121.5 39.9 116.4 38.9 121.6 41.8 123.4 43.9 125.3 45.8 126.6 49.2 119.7 50.2 127.4 46.8 130.3 40.1 124.3 42.9 129.5 36.1 120.4 34.3 108.9 30.6 104.1 29.6 106.5 25 102.7 26.9 100.2 22 100.8 25.3 110.3 22.8 108.3 23.1 113.3 22.6 114.1 24.5 118.1 20 110.3 18.3 109.5 27.6 99.7 29.7 91.1 29.3 88.9 28.7 87 31.5 80.1 30.3 81.2 27.9 89 32 91.7 29.6 95 28.7 97.5 33 97 36.6 101.8 36.4 94.9 40.1 94.7 38.5 106.2 40.8 111.7 43.8 87.6 39.5 76 37.1 79.9 38 75.5 43.9 81.3 47.8 88.1 41.7 82.9 42.8 93.5 45.6 84 43.7 112 24.4 98.6 22.4 103.9 26.6 106.7
Asia/Singapore 1.3 103.8
Asia/Srednekolymsk 67.5 153.7
Asia/Taipei 25.1 121.5 25 121.5 22.6 120.3 24 121.6 23.6 119.6 24.4 118.3
Asia/Tashkent 41.3 69.3 41.3 69.2 39.7 67 39.8 64.4 41.4 60.4 42.5 59.6 37.2 67.3 40.4 71.8
Asia/Tbilisi 41.7 44.8 41.6 41.6 42.5 42.6 43 42.7
Asia/Tehran 35.7 51.4 30.3 48.3 31.3 48.7 34.3 47.1 35.3 47 33.6 46.4 38.1 46.3 37.5 45.1 32.7 51.7 29.6 52.6 29 50.8 27.2 56.3 26.6 54.9 30.3 57.1 36.3 59.6 32.9 59.2 29.5 60.9 25.3 60.6 31.9 54.4 36.2 57.7 37.3 49.6 26.5 54
Asia/Thimphu 27.5 89.7 27.5 89.6 27.3 91.5
Asia/Tokyo 35.7 139.7 43.1 141.4 43.8 142.4 43 144.4 41.8 140.7 44.4 143.2 45.4 141.7 44 145.2 34.7 135.5 34.4 132.5 33.6 130.4 31.6 130.6 34.2 129.3 26.2 127.7 24.3 124.2 24.8 125.3 28.4 129.5 27.1 142.2 26 131.3 24.5 123
Asia/Tomsk 56.5 85
Asia/Ulaanbaatar 47.9 106.9 43.6 104.4 48.1 114.5 46.4 102.8 50.4 100.2
Asia/Ust-Nera 64.6 143.2
Asia/Vientiane 18 102.6 19.9 102.1 15.1 105.8 20.7 102
Asia/Vladivostok 43.2 131.9 43.1 131.9 48.5 135.1 50.6 137 46.6 142.7
Asia/Yakutsk 62 129.7 52 113.5 50.3 127.5 71.6 128.9
Asia/Yangon 16.8 96.2 21.2 94.9 22 96.1 20.8 97 20.1 92.9 12.4 98.6 21.3 99.6 25.4 97.4 14.1 98.2
Asia/Yekaterinburg 56.9 60.6 56.8 60.6 54.7 56 58 56.3 51.8 55.1 57.2 65.5 61.3 73.4 66.5 66.6 69.3 88.2 61 69
Asia/Yerevan 40.2 44.5
Atlantic/Azores 37.7 -25.7
Atlantic/Bermuda 32.3 -64.8
Atlantic/Canary 28.1 -15.4
Atlantic/Cape_Verde 14.9 -23.5
Atlantic/Faroe 62 -6.8
Atlantic/Madeira 32.6 -16.9
Atlantic/Reykjavik 64.2 -21.9
Atlantic/South_Georgia -54.3 -36.5
Atlantic/St_Helena -15.9 -5.7
Atlantic/Stanley -51.7 -57.9
Australia/Adelaide -34.9 138.6 -32.1 133.7 -29 134.8 -37.8 140.8 -27.5 135.4 -32.5 137.8 -35.7 137.6
Australia/Brisbane -27.5 153 -16.9 145.8 -10.6 142.2 -20.7 139.5 -23.4 150.5 -28 153.4 -27.4 141.8 -28.5 149 -26.4 146.2 -12.6 141.9 -28.2 152
Australia/Broken_Hill -31.9 141.4
Australia/Darwin -12.5 130.8 -23.7 133.9 -25.3 131 -12.2 136.8 -19.6 134.2 -14.5 132.3
Australia/Eucla -31.7 128.9
Australia/Hobart -42.9 147.3
Australia/Lindeman -20.3 149
Australia/Lord_Howe -31.6 159.1
Australia/Melbourne -37.8 145 -36.7 142.2 -38.3 141.6
Australia/Perth -31.9 115.8 -32 115.9 -18 122.2 -17.3 123.6 -15.8 128.7 -33.9 121.9 -30.7 121.5 -20.3 118.6
Australia/Sydney -33.9 151.2 -28.6 153.6 -34.2 142.1 -30.5 151.7 -30.1 145.9 -36.1 146.9 -29.4 142 -29.5 149.8
Europe/Amsterdam 52.4 4.9
Europe/Andorra 42.5 1.5
Europe/Astrakhan 46.4 48
Europe/Athens 38 23.7 40.6 22.9 39.6 19.9 37.8 20.9 38.2 21.7 35.3 25.1 35.5 24 36.4 28.2 37.4 25.4 39.1 26.6 41.1 25.4 39.7 21.6 37.8 26.9 36.9 27.3 38.4 26.1
Europe/Belgrade 44.8 20.5
Europe/Berlin 52.5 13.4
Europe/Bratislava 48.1 17.1 48.7 21.2
Europe/Brussels 50.8 4.3
Europe/Bucharest 44.4 26.1 45.8 24.1 46.8 23.6 46.2 21.3 45.8 21.2 47.1 21.9 47.8 22.9 47.2 27.6 44.6 22.6 44.2 28.6
Europe/Budapest 47.5 19.1 47.5 21.6 46.2 20.2
Europe/Busingen 47.7 8.7
Europe/Chisinau 47 28.8 47.8 27.9
Europe/Copenhagen 55.7 12.6
Europe/Dublin 53.3 -6.2 53.3 -6.3 51.9 -8.5 53.3 -9.1 54.9 -8.3
Europe/Gibraltar 36.1 -5.3
Europe/Guernsey 49.5 -2.5
Europe/Helsinki 60.2 25 60.5 22.3 63.1 21.6 65 25.5 66.5 25.7 68.4 23.6 68.9 27 65.8 24.2 69.9 27 67.6 23.6 62.6 29.8 61.1 28.2
Europe/Isle_of_Man 54.1 -4.5
Europe/Istanbul 41 29 38.4 27.1 37 27.4 41.7 26.6 36.9 30.7 39.9 32.9 37 35.3 37.1 37.4 36.2 36.2 38.7 35.5 37.9 40.2 39.9 41.3 40.6 43.1 41 39.7 38.5 43.4 41.3 36.3 38.6 34.8 36.6 29.1 37.8 29.1 40.1 26.4 38.7 39.2
Europe/Jersey 49.2 -2.1
Europe/Kaliningrad 54.7 20.5
Europe/Kirov 58.6 49.6
Europe/Kyiv 50.4 30.5 50.5 30.5 49.8 24 48.6 22.3 50.8 25.3 48.3 25.9 48.5 35 50 36.2 48 37.8 47.1 37.5 46.5 30.7 46.6 32.6 47.9 33.4 49.6 34.5
Europe/Lisbon 38.7 -9.1 41.1 -8.6 37 -7.9 41.8 -6.8 39.8 -7.5 38.6 -7.9
Europe/Ljubljana 46 14.5
Europe/London 51.5 -0.1 50.7 -3.5 50.1 -5.5 53.5 -2.2 55.9 -3.2 57.5 -4.2 60.2 -1.1 52.6 1.3 51.1 1.3 50.8 -1.1 58.2 -6.4
Europe/Luxembourg 49.6 6.2
Europe/Madrid 40.4 -3.7 41.4 2.2 39.5 -0.4 38.4 -0.5 37.6 -1 36.8 -2.5 36.7 -4.4 37.4 -6 37.3 -6.9 38.9 -6.9 42.4 -8.6 43.4 -8.4 43.3 -3 41 -5.7 39.6 2.6 38.9 1.4 39.9 4.2 36.1 -5.4 41.7 -0.9 42.9 -8.5 36.5 -6.3 42.6 -5.6
Europe/Malta 35.9 14.5
Europe/Mariehamn 60.1 19.9
Europe/Minsk 53.9 27.6 53.7 23.8 52.1 23.7 52.4 31 55.2 30.2
Europe/Monaco 43.7 7.4
Europe/Moscow 55.8 37.6 59.9 30.3 69 33.1 64.5 40.5 61.8 34.3 45 39 43.6 39.7 44 43.1 43 44.7 43 47.5 54.8 32 50.6 36.6 51.7 39.2 47.2 39.7 56.3 44 55.8 49.1 57.8 28.3 61.7 50.8 53.2 45 67.5 64 53.2 34.4 66.1 60
Europe/Oslo 59.9 10.8 59.9 10.7 60.4 5.3 63.4 10.4 67.3 14.4 68.4 17.4 69.6 19 70 23.3 70.7 25.7 69.7 30 68.2 13.6 69.5 25.5
Europe/Paris 48.9 2.3 48.9 2.4 49.2 -0.3 49.6 -1.6 48.6 -2 48.4 -4.5 47.2 -1.6 50.9 1.9 44.8 -0.6 43.6 1.4 43.3 5.4 43.7 7.3 45.8 4.8 48.6 7.8 42.7 9.4 41.9 8.7 42.7 2.9 46.2 -1.2 49.5 0.1 43.5 -1.5
Europe/Podgorica 42.4 19.3
Europe/Prague 50.1 14.4
Europe/Riga 57 24.1
Europe/Rome 41.9 12.5 39.2 9.1 40.9 9.5 40.7 8.6 38.1 13.4 37.5 15.1 38 12.5 35.5 12.6 40.6 18 41.1 16.9 45.4 12.3 45.5 9.2 46.5 11.4 45.6 13.8 43.8 11.3 40.9 14.3 36.8 14.9
Europe/Samara 53.2 50.1
Europe/San_Marino 43.9 12.5
Europe/Sarajevo 43.9 18.4
Europe/Saratov 51.6 46
Europe/Simferopol 45 34.1
Europe/Skopje 42 21.4
Europe/Sofia 42.7 23.3 43.2 27.9 44 22.9 41.8 23.5
Europe/Stockholm 59.3 18.1 57.7 12 55.6 13 62.4 17.3 63.8 20.3 65.6 22.1 67.8 20.2 64.6 18.7 57.6 18.3 67.1 20.7 66.5 23
Europe/Tallinn 59.4 24.8 58.4 24.5
Europe/Tirane 41.3 19.8 40.1 19.7
Europe/Ulyanovsk 54.3 48.4
Europe/Vaduz 47.1 9.5
Europe/Vatican 41.9 12.5
Europe/Vienna 48.2 16.3
Europe/Vilnius 54.7 25.3 54.9 23.9 55.7 21.1
Europe/Volgograd 48.7 44.4
Europe/Warsaw 52.2 21 53.1 23.2 51.2 22.6 50 22 54.4 18.6 50.1 19.9 51.1 17 53.4 14.6 49.3 20 50.7 23.3
Europe/Zagreb 45.8 16
Europe/Zurich 47.4 8.5
Indian/Antananarivo -18.9 47.5
Indian/Chagos -7.3 72.4
Indian/Christmas -10.4 105.7
Indian/Cocos -12.2 96.9
Indian/Comoro -11.7 43.3
Indian/Kerguelen -49.4 70.2
Indian/Mahe -4.7 55.5
Indian/Maldives 4.2 73.5
Indian/Mauritius -20.2 57.5
Indian/Mayotte -12.8 45.2
Indian/Reunion -20.9 55.5
Pacific/Apia -13.8 -171.7
Pacific/Auckland -36.9 174.8 -45 168.7 -43.5 172.6 -46.4 168.3
Pacific/Bougainville -6.2 155.6
Pacific/Chatham -44 -176.6
Pacific/Chuuk 7.4 151.8
Pacific/Easter -27.1 -109.4
Pacific/Efate -17.7 168.4
Pacific/Fakaofo -9.4 -171.2
Pacific/Fiji -18.1 178.4
Pacific/Funafuti -8.5 179.2
Pacific/Galapagos -0.9 -89.6
Pacific/Gambier -23.1 -134.9
Pacific/Guadalcanal -9.5 160.2
Pacific/Guam 13.5 144.8
Pacific/Honolulu 21.3 -157.9 19.7 -155.1 20.9 -156.5 22 -159.4
Pacific/Kanton -2.8 -171.7
Pacific/Kiritimati 1.9 -157.3
Pacific/Kosrae 5.3 163
Pacific/Kwajalein 9.1 167.3
Pacific/Majuro 7.2 171.2
Pacific/Marquesas -9 -139.5
Pacific/Midway 28.2 -177.4
Pacific/Nauru -0.5 166.9
Pacific/Niue -19 -169.9
Pacific/Norfolk -29.1 168
Pacific/Noumea -22.3 166.4
Pacific/Pago_Pago -14.3 -170.7
Pacific/Palau 7.3 134.5
Pacific/Pitcairn -25.1 -130.1
Pacific/Pohnpei 7 158.2
Pacific/Port_Moresby -9.5 147.2
Pacific/Rarotonga -21.2 -159.8
Pacific/Saipan 15.2 145.8
Pacific/Tahiti -17.5 -149.6
Pacific/Tarawa 1.4 173
Pacific/Tongatapu -21.1 -175.2
Pacific/Wake 19.3 166.6
Pacific/Wallis -13.3 -176.2`
