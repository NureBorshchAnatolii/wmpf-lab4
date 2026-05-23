const { prisma, Prisma } = require('./db');

function parseDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid date value provided.');
  }
  return date;
}

function getNights(checkIn, checkOut) {
  const millisPerNight = 24 * 60 * 60 * 1000;
  const nights = Math.ceil((checkOut - checkIn) / millisPerNight);
  if (nights <= 0) {
    throw new Error('checkOut must be after checkIn.');
  }
  return nights;
}

async function getAvailableRooms({ hotelId, checkIn, checkOut, capacity }) {
  const parsedCheckIn = parseDate(checkIn);
  const parsedCheckOut = parseDate(checkOut);

  if (parsedCheckIn >= parsedCheckOut) {
    throw new Error('checkOut must be after checkIn.');
  }

  const where = {
    isActive: true,
    ...(hotelId ? { hotelId: Number(hotelId) } : {}),
    ...(capacity ? { capacity: { gte: Number(capacity) } } : {}),
    reservations: {
      none: {
        checkIn: { lt: parsedCheckOut },
        checkOut: { gt: parsedCheckIn },
      },
    },
  };

  return prisma.room.findMany({
    where,
    include: {
      hotel: true,
    },
    orderBy: [{ hotelId: 'asc' }, { roomNumber: 'asc' }],
  });
}

async function addReservation({
  customer,
  roomId,
  checkIn,
  checkOut,
  serviceItems = [],
}) {
  const parsedCheckIn = parseDate(checkIn);
  const parsedCheckOut = parseDate(checkOut);
  const nights = getNights(parsedCheckIn, parsedCheckOut);

  return prisma.$transaction(async (tx) => {
    const room = await tx.room.findUnique({
      where: { id: Number(roomId) },
      include: { hotel: true },
    });

    if (!room || !room.isActive) {
      throw new Error('Room was not found or is inactive.');
    }

    const overlappingReservation = await tx.reservation.findFirst({
      where: {
        roomId: room.id,
        checkIn: { lt: parsedCheckOut },
        checkOut: { gt: parsedCheckIn },
      },
      select: { id: true },
    });

    if (overlappingReservation) {
      throw new Error('Room is already booked for selected dates.');
    }

    const dbCustomer = await tx.customer.upsert({
      where: { email: customer.email },
      update: {
        firstName: customer.firstName,
        lastName: customer.lastName,
        phone: customer.phone,
      },
      create: {
        firstName: customer.firstName,
        lastName: customer.lastName,
        email: customer.email,
        phone: customer.phone,
      },
    });

    const baseTotal = Number(room.pricePerNight) * nights;

    let servicesTotal = 0;
    const normalizedServices = [];

    if (serviceItems.length > 0) {
      for (const item of serviceItems) {
        const service = await tx.service.findFirst({
          where: {
            id: Number(item.serviceId),
            hotelId: room.hotelId,
          },
        });

        if (!service) {
          throw new Error(`Service ${item.serviceId} does not belong to this hotel.`);
        }

        const quantity = Number(item.quantity || 1);
        if (quantity <= 0) {
          throw new Error('Service quantity must be greater than zero.');
        }

        servicesTotal += Number(service.price) * quantity;
        normalizedServices.push({
          serviceId: service.id,
          quantity,
        });
      }
    }

    const reservation = await tx.reservation.create({
      data: {
        customerId: dbCustomer.id,
        roomId: room.id,
        checkIn: parsedCheckIn,
        checkOut: parsedCheckOut,
        totalPrice: new Prisma.Decimal(baseTotal + servicesTotal),
      },
    });

    if (normalizedServices.length > 0) {
      await tx.reservationService.createMany({
        data: normalizedServices.map((s) => ({
          reservationId: reservation.id,
          serviceId: s.serviceId,
          quantity: s.quantity,
        })),
      });
    }

    return tx.reservation.findUnique({
      where: { id: reservation.id },
      include: {
        customer: true,
        room: { include: { hotel: true } },
        reservationServices: {
          include: { service: true },
        },
      },
    });
  });
}

async function deleteReservation(reservationId) {
  const id = Number(reservationId);

  const existing = await prisma.reservation.findUnique({ where: { id } });
  if (!existing) {
    return null;
  }

  await prisma.reservation.delete({ where: { id } });
  return existing;
}

async function searchHotelsByCitySafe(city) {
  return prisma.$queryRaw`
    SELECT id, name, city, address
    FROM "Hotel"
    WHERE city ILIKE ${city}
    ORDER BY name ASC
  `;
}

module.exports = {
  addReservation,
  deleteReservation,
  getAvailableRooms,
  searchHotelsByCitySafe,
};
