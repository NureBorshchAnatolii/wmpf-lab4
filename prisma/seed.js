const { PrismaClient, RoomType } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
  const kyivHotel = await prisma.hotel.upsert({
    where: { id: 1 },
    update: {},
    create: {
      name: 'Riverside Grand',
      city: 'Kyiv',
      address: '12 River St',
    },
  });

  const lvivHotel = await prisma.hotel.upsert({
    where: { id: 2 },
    update: {},
    create: {
      name: 'Old Town Residence',
      city: 'Lviv',
      address: '4 Market Sq',
    },
  });

  await prisma.room.createMany({
    data: [
      { hotelId: kyivHotel.id, roomNumber: '101', type: RoomType.SINGLE, capacity: 1, pricePerNight: 70, isActive: true },
      { hotelId: kyivHotel.id, roomNumber: '201', type: RoomType.DOUBLE, capacity: 2, pricePerNight: 110, isActive: true },
      { hotelId: lvivHotel.id, roomNumber: '15', type: RoomType.DOUBLE, capacity: 2, pricePerNight: 90, isActive: true },
      { hotelId: lvivHotel.id, roomNumber: '22', type: RoomType.SUITE, capacity: 4, pricePerNight: 180, isActive: true },
    ],
    skipDuplicates: true,
  });

  await prisma.service.createMany({
    data: [
      { hotelId: kyivHotel.id, name: 'Breakfast', price: 15 },
      { hotelId: kyivHotel.id, name: 'Airport Transfer', price: 35 },
      { hotelId: lvivHotel.id, name: 'Breakfast', price: 10 },
      { hotelId: lvivHotel.id, name: 'Spa Access', price: 25 },
    ],
    skipDuplicates: true,
  });

  await prisma.customer.upsert({
    where: { email: 'demo.customer@example.com' },
    update: {},
    create: {
      firstName: 'Demo',
      lastName: 'Customer',
      email: 'demo.customer@example.com',
      phone: '+380000000000',
    },
  });

  console.log('Seed completed.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
