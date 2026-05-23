require('dotenv').config();

const express = require('express');
const {
	addReservation,
	deleteReservation,
	getAvailableRooms,
	searchHotelsByCitySafe,
} = require('./src/reservationService');
const { setupSwagger } = require('./src/swagger');
const { prisma, Prisma } = require('./src/db');

const app = express();
app.use(express.json());

setupSwagger(app);

function toInt(value, fieldName = 'id') {
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed <= 0) {
		throw new Error(`${fieldName} must be a positive integer.`);
	}
	return parsed;
}

function toDate(value, fieldName) {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) {
		throw new Error(`${fieldName} must be a valid date.`);
	}
	return date;
}

function handlePrismaError(res, error) {
	if (error instanceof Prisma.PrismaClientKnownRequestError) {
		if (error.code === 'P2002') {
			return res.status(409).json({ message: 'Unique constraint violation.', meta: error.meta });
		}
		if (error.code === 'P2003') {
			return res.status(400).json({ message: 'Foreign key constraint failed.', meta: error.meta });
		}
		if (error.code === 'P2025') {
			return res.status(404).json({ message: 'Entity not found.' });
		}
	}

	return res.status(400).json({ message: error.message });
}

function parseRoomPayload(body) {
	const payload = {
		hotelId: toInt(body.hotelId, 'hotelId'),
		roomNumber: String(body.roomNumber || '').trim(),
		type: String(body.type || '').toUpperCase(),
		capacity: Number(body.capacity),
		pricePerNight: new Prisma.Decimal(body.pricePerNight),
		isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
	};

	if (!payload.roomNumber) {
		throw new Error('roomNumber is required.');
	}
	if (!['SINGLE', 'DOUBLE', 'SUITE'].includes(payload.type)) {
		throw new Error('type must be SINGLE, DOUBLE, or SUITE.');
	}
	if (!Number.isInteger(payload.capacity) || payload.capacity <= 0) {
		throw new Error('capacity must be a positive integer.');
	}

	return payload;
}

function parseServiceItems(serviceItems) {
	if (!Array.isArray(serviceItems)) {
		throw new Error('serviceItems must be an array.');
	}

	return serviceItems.map((item) => {
		const serviceId = toInt(item.serviceId, 'serviceId');
		const quantity = item.quantity === undefined ? 1 : Number(item.quantity);
		if (!Number.isInteger(quantity) || quantity <= 0) {
			throw new Error('Service quantity must be a positive integer.');
		}
		return { serviceId, quantity };
	});
}

/**
 * @swagger
 * /hotels:
 *   get:
 *     summary: List hotels
 *     tags: [Hotels]
 *     responses:
 *       200:
 *         description: Hotels list
 *   post:
 *     summary: Create hotel
 *     tags: [Hotels]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, city, address]
 *             properties:
 *               name: { type: string }
 *               city: { type: string }
 *               address: { type: string }
 *     responses:
 *       201:
 *         description: Hotel created
 */
app.get('/hotels', async (_req, res) => {
	try {
		const hotels = await prisma.hotel.findMany({
			include: { rooms: true, services: true },
			orderBy: { id: 'asc' },
		});
		res.status(200).json(hotels);
	} catch (error) {
		handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /hotels/{id}:
 *   get:
 *     summary: Get hotel by ID
 *     tags: [Hotels]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Hotel
 *       404:
 *         description: Not found
 *   put:
 *     summary: Update hotel by ID
 *     tags: [Hotels]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               city: { type: string }
 *               address: { type: string }
 *     responses:
 *       200:
 *         description: Hotel updated
 *   delete:
 *     summary: Delete hotel by ID
 *     tags: [Hotels]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Hotel deleted
 */
app.get('/hotels/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		const hotel = await prisma.hotel.findUnique({
			where: { id },
			include: { rooms: true, services: true },
		});
		if (!hotel) {
			return res.status(404).json({ message: 'Hotel not found.' });
		}
		return res.status(200).json(hotel);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.post('/hotels', async (req, res) => {
	try {
		const created = await prisma.hotel.create({
			data: {
				name: String(req.body.name || '').trim(),
				city: String(req.body.city || '').trim(),
				address: String(req.body.address || '').trim(),
			},
		});
		return res.status(201).json(created);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.put('/hotels/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		const updated = await prisma.hotel.update({
			where: { id },
			data: {
				name: req.body.name !== undefined ? String(req.body.name).trim() : undefined,
				city: req.body.city !== undefined ? String(req.body.city).trim() : undefined,
				address: req.body.address !== undefined ? String(req.body.address).trim() : undefined,
			},
		});
		return res.status(200).json(updated);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.delete('/hotels/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		await prisma.hotel.delete({ where: { id } });
		return res.status(200).json({ message: 'Hotel deleted.' });
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /rooms:
 *   get:
 *     summary: List rooms
 *     tags: [Rooms]
 *     responses:
 *       200:
 *         description: Rooms list
 *   post:
 *     summary: Create room
 *     tags: [Rooms]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [hotelId, roomNumber, type, capacity, pricePerNight]
 *             properties:
 *               hotelId: { type: integer }
 *               roomNumber: { type: string }
 *               type: { type: string, enum: [SINGLE, DOUBLE, SUITE] }
 *               capacity: { type: integer }
 *               pricePerNight: { type: number }
 *               isActive: { type: boolean }
 *     responses:
 *       201:
 *         description: Room created
 */
app.get('/rooms', async (_req, res) => {
	try {
		const rooms = await prisma.room.findMany({
			include: { hotel: true },
			orderBy: { id: 'asc' },
		});
		res.status(200).json(rooms);
	} catch (error) {
		handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /rooms/{id}:
 *   get:
 *     summary: Get room by ID
 *     tags: [Rooms]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Room
 *       404:
 *         description: Not found
 *   put:
 *     summary: Update room by ID
 *     tags: [Rooms]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               hotelId: { type: integer }
 *               roomNumber: { type: string }
 *               type: { type: string, enum: [SINGLE, DOUBLE, SUITE] }
 *               capacity: { type: integer }
 *               pricePerNight: { type: number }
 *               isActive: { type: boolean }
 *     responses:
 *       200:
 *         description: Room updated
 *   delete:
 *     summary: Delete room by ID
 *     tags: [Rooms]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Room deleted
 */
app.get('/rooms/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		const room = await prisma.room.findUnique({
			where: { id },
			include: { hotel: true, reservations: true },
		});
		if (!room) {
			return res.status(404).json({ message: 'Room not found.' });
		}
		return res.status(200).json(room);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.post('/rooms', async (req, res) => {
	try {
		const data = parseRoomPayload(req.body);
		const created = await prisma.room.create({ data, include: { hotel: true } });
		return res.status(201).json(created);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.put('/rooms/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		const roomPatch = {};

		if (req.body.hotelId !== undefined) roomPatch.hotelId = toInt(req.body.hotelId, 'hotelId');
		if (req.body.roomNumber !== undefined) roomPatch.roomNumber = String(req.body.roomNumber).trim();
		if (req.body.type !== undefined) {
			const type = String(req.body.type).toUpperCase();
			if (!['SINGLE', 'DOUBLE', 'SUITE'].includes(type)) {
				throw new Error('type must be SINGLE, DOUBLE, or SUITE.');
			}
			roomPatch.type = type;
		}
		if (req.body.capacity !== undefined) {
			const capacity = Number(req.body.capacity);
			if (!Number.isInteger(capacity) || capacity <= 0) {
				throw new Error('capacity must be a positive integer.');
			}
			roomPatch.capacity = capacity;
		}
		if (req.body.pricePerNight !== undefined) roomPatch.pricePerNight = new Prisma.Decimal(req.body.pricePerNight);
		if (req.body.isActive !== undefined) roomPatch.isActive = Boolean(req.body.isActive);

		const updated = await prisma.room.update({
			where: { id },
			data: roomPatch,
			include: { hotel: true },
		});
		return res.status(200).json(updated);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.delete('/rooms/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		await prisma.room.delete({ where: { id } });
		return res.status(200).json({ message: 'Room deleted.' });
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /customers:
 *   get:
 *     summary: List customers
 *     tags: [Customers]
 *     responses:
 *       200:
 *         description: Customers list
 *   post:
 *     summary: Create customer
 *     tags: [Customers]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [firstName, lastName, email, phone]
 *             properties:
 *               firstName: { type: string }
 *               lastName: { type: string }
 *               email: { type: string }
 *               phone: { type: string }
 *     responses:
 *       201:
 *         description: Customer created
 */
app.get('/customers', async (_req, res) => {
	try {
		const customers = await prisma.customer.findMany({
			include: { reservations: true },
			orderBy: { id: 'asc' },
		});
		res.status(200).json(customers);
	} catch (error) {
		handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /customers/{id}:
 *   get:
 *     summary: Get customer by ID
 *     tags: [Customers]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Customer
 *       404:
 *         description: Not found
 *   put:
 *     summary: Update customer by ID
 *     tags: [Customers]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               firstName: { type: string }
 *               lastName: { type: string }
 *               email: { type: string }
 *               phone: { type: string }
 *     responses:
 *       200:
 *         description: Customer updated
 *   delete:
 *     summary: Delete customer by ID
 *     tags: [Customers]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Customer deleted
 */
app.get('/customers/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		const customer = await prisma.customer.findUnique({
			where: { id },
			include: { reservations: true },
		});
		if (!customer) {
			return res.status(404).json({ message: 'Customer not found.' });
		}
		return res.status(200).json(customer);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.post('/customers', async (req, res) => {
	try {
		const created = await prisma.customer.create({
			data: {
				firstName: String(req.body.firstName || '').trim(),
				lastName: String(req.body.lastName || '').trim(),
				email: String(req.body.email || '').trim(),
				phone: String(req.body.phone || '').trim(),
			},
		});
		return res.status(201).json(created);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.put('/customers/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		const updated = await prisma.customer.update({
			where: { id },
			data: {
				firstName: req.body.firstName !== undefined ? String(req.body.firstName).trim() : undefined,
				lastName: req.body.lastName !== undefined ? String(req.body.lastName).trim() : undefined,
				email: req.body.email !== undefined ? String(req.body.email).trim() : undefined,
				phone: req.body.phone !== undefined ? String(req.body.phone).trim() : undefined,
			},
		});
		return res.status(200).json(updated);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.delete('/customers/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		await prisma.customer.delete({ where: { id } });
		return res.status(200).json({ message: 'Customer deleted.' });
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /services:
 *   get:
 *     summary: List services
 *     tags: [Services]
 *     responses:
 *       200:
 *         description: Services list
 *   post:
 *     summary: Create service
 *     tags: [Services]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [hotelId, name, price]
 *             properties:
 *               hotelId: { type: integer }
 *               name: { type: string }
 *               price: { type: number }
 *     responses:
 *       201:
 *         description: Service created
 */
app.get('/services', async (_req, res) => {
	try {
		const services = await prisma.service.findMany({
			include: { hotel: true },
			orderBy: { id: 'asc' },
		});
		res.status(200).json(services);
	} catch (error) {
		handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /services/{id}:
 *   get:
 *     summary: Get service by ID
 *     tags: [Services]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Service
 *       404:
 *         description: Not found
 *   put:
 *     summary: Update service by ID
 *     tags: [Services]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               hotelId: { type: integer }
 *               name: { type: string }
 *               price: { type: number }
 *     responses:
 *       200:
 *         description: Service updated
 *   delete:
 *     summary: Delete service by ID
 *     tags: [Services]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Service deleted
 */
app.get('/services/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		const service = await prisma.service.findUnique({
			where: { id },
			include: { hotel: true, reservationServices: true },
		});
		if (!service) {
			return res.status(404).json({ message: 'Service not found.' });
		}
		return res.status(200).json(service);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.post('/services', async (req, res) => {
	try {
		const created = await prisma.service.create({
			data: {
				hotelId: toInt(req.body.hotelId, 'hotelId'),
				name: String(req.body.name || '').trim(),
				price: new Prisma.Decimal(req.body.price),
			},
			include: { hotel: true },
		});
		return res.status(201).json(created);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.put('/services/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		const patch = {};
		if (req.body.hotelId !== undefined) patch.hotelId = toInt(req.body.hotelId, 'hotelId');
		if (req.body.name !== undefined) patch.name = String(req.body.name).trim();
		if (req.body.price !== undefined) patch.price = new Prisma.Decimal(req.body.price);

		const updated = await prisma.service.update({
			where: { id },
			data: patch,
			include: { hotel: true },
		});
		return res.status(200).json(updated);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

app.delete('/services/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		await prisma.service.delete({ where: { id } });
		return res.status(200).json({ message: 'Service deleted.' });
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /reservations:
 *   get:
 *     summary: List reservations
 *     tags: [Reservations]
 *     responses:
 *       200:
 *         description: Reservations list
 */
app.get('/reservations', async (_req, res) => {
	try {
		const reservations = await prisma.reservation.findMany({
			include: {
				customer: true,
				room: { include: { hotel: true } },
				reservationServices: { include: { service: true } },
			},
			orderBy: { id: 'asc' },
		});
		res.status(200).json(reservations);
	} catch (error) {
		handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /reservations/{id}:
 *   get:
 *     summary: Get reservation by ID
 *     tags: [Reservations]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Reservation
 *       404:
 *         description: Not found
 *   put:
 *     summary: Update reservation by ID
 *     tags: [Reservations]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               customerId: { type: integer }
 *               roomId: { type: integer }
 *               checkIn: { type: string, format: date-time }
 *               checkOut: { type: string, format: date-time }
 *               serviceItems:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     serviceId: { type: integer }
 *                     quantity: { type: integer }
 *     responses:
 *       200:
 *         description: Reservation updated
 */
app.get('/reservations/:id', async (req, res) => {
	try {
		const id = toInt(req.params.id);
		const reservation = await prisma.reservation.findUnique({
			where: { id },
			include: {
				customer: true,
				room: { include: { hotel: true } },
				reservationServices: { include: { service: true } },
			},
		});
		if (!reservation) {
			return res.status(404).json({ message: 'Reservation not found.' });
		}
		return res.status(200).json(reservation);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /reservations:
 *   post:
 *     summary: Create a reservation
 *     tags: [Reservations]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - customer
 *               - roomId
 *               - checkIn
 *               - checkOut
 *             properties:
 *               customer:
 *                 type: object
 *                 required: [firstName, lastName, email, phone]
 *                 properties:
 *                   firstName: { type: string }
 *                   lastName: { type: string }
 *                   email: { type: string }
 *                   phone: { type: string }
 *               roomId:
 *                 type: integer
 *               checkIn:
 *                 type: string
 *                 format: date-time
 *               checkOut:
 *                 type: string
 *                 format: date-time
 *               serviceItems:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     serviceId: { type: integer }
 *                     quantity: { type: integer, default: 1 }
 *     responses:
 *       201:
 *         description: Reservation created
 *       400:
 *         description: Invalid request
 */
app.post('/reservations', async (req, res) => {
	try {
		const reservation = await addReservation(req.body);
		res.status(201).json(reservation);
	} catch (error) {
		handlePrismaError(res, error);
	}
});

app.put('/reservations/:id', async (req, res) => {
	try {
		const reservationId = toInt(req.params.id);
		const serviceItems = req.body.serviceItems !== undefined ? parseServiceItems(req.body.serviceItems) : null;

		const updated = await prisma.$transaction(async (tx) => {
			const existing = await tx.reservation.findUnique({
				where: { id: reservationId },
				include: {
					room: true,
					reservationServices: { include: { service: true } },
				},
			});

			if (!existing) {
				throw new Prisma.PrismaClientKnownRequestError('Not found', {
					code: 'P2025',
					clientVersion: 'custom',
				});
			}

			const nextRoomId = req.body.roomId !== undefined ? toInt(req.body.roomId, 'roomId') : existing.roomId;
			const nextCustomerId = req.body.customerId !== undefined ? toInt(req.body.customerId, 'customerId') : existing.customerId;
			const nextCheckIn = req.body.checkIn !== undefined ? toDate(req.body.checkIn, 'checkIn') : existing.checkIn;
			const nextCheckOut = req.body.checkOut !== undefined ? toDate(req.body.checkOut, 'checkOut') : existing.checkOut;

			if (nextCheckOut <= nextCheckIn) {
				throw new Error('checkOut must be after checkIn.');
			}

			const room = await tx.room.findUnique({ where: { id: nextRoomId } });
			if (!room) {
				throw new Error('Room not found.');
			}

			const overlapping = await tx.reservation.findFirst({
				where: {
					roomId: nextRoomId,
					id: { not: reservationId },
					checkIn: { lt: nextCheckOut },
					checkOut: { gt: nextCheckIn },
				},
				select: { id: true },
			});

			if (overlapping) {
				throw new Error('Room is already booked for selected dates.');
			}

			const millisPerNight = 24 * 60 * 60 * 1000;
			const nights = Math.ceil((nextCheckOut - nextCheckIn) / millisPerNight);
			if (nights <= 0) {
				throw new Error('checkOut must be after checkIn.');
			}

			const resolvedServices =
				serviceItems === null
					? existing.reservationServices.map((rs) => ({ serviceId: rs.serviceId, quantity: rs.quantity }))
					: serviceItems;

			let servicesTotal = 0;
			for (const item of resolvedServices) {
				const service = await tx.service.findFirst({
					where: { id: item.serviceId, hotelId: room.hotelId },
				});
				if (!service) {
					throw new Error(`Service ${item.serviceId} does not belong to this hotel's room.`);
				}
				servicesTotal += Number(service.price) * item.quantity;
			}

			const totalPrice = new Prisma.Decimal(Number(room.pricePerNight) * nights + servicesTotal);

			await tx.reservation.update({
				where: { id: reservationId },
				data: {
					customerId: nextCustomerId,
					roomId: nextRoomId,
					checkIn: nextCheckIn,
					checkOut: nextCheckOut,
					totalPrice,
				},
			});

			if (serviceItems !== null) {
				await tx.reservationService.deleteMany({ where: { reservationId } });
				if (resolvedServices.length > 0) {
					await tx.reservationService.createMany({
						data: resolvedServices.map((item) => ({
							reservationId,
							serviceId: item.serviceId,
							quantity: item.quantity,
						})),
					});
				}
			}

			return tx.reservation.findUnique({
				where: { id: reservationId },
				include: {
					customer: true,
					room: { include: { hotel: true } },
					reservationServices: { include: { service: true } },
				},
			});
		});

		return res.status(200).json(updated);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /reservations/{id}:
 *   delete:
 *     summary: Delete reservation by ID
 *     tags: [Reservations]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Reservation deleted
 *       404:
 *         description: Reservation not found
 */
app.delete('/reservations/:id', async (req, res) => {
	try {
		const deleted = await deleteReservation(req.params.id);
		if (!deleted) {
			return res.status(404).json({ message: 'Reservation not found.' });
		}
		return res.status(200).json({ message: 'Reservation deleted.', reservation: deleted });
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /rooms/available:
 *   get:
 *     summary: View available rooms for date range
 *     tags: [Rooms]
 *     parameters:
 *       - in: query
 *         name: hotelId
 *         schema: { type: integer }
 *       - in: query
 *         name: checkIn
 *         required: true
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: checkOut
 *         required: true
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: capacity
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Available rooms list
 */
app.get('/rooms/available', async (req, res) => {
	try {
		const rooms = await getAvailableRooms(req.query);
		res.status(200).json(rooms);
	} catch (error) {
		handlePrismaError(res, error);
	}
});

/**
 * @swagger
 * /hotels/search:
 *   get:
 *     summary: Search hotels by city
 *     tags: [Hotels]
 *     parameters:
 *       - in: query
 *         name: city
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Matching hotels
 */
app.get('/hotels/search', async (req, res) => {
	try {
		const city = req.query.city;
		if (!city) {
			return res.status(400).json({ message: 'city query parameter is required.' });
		}

		const hotels = await searchHotelsByCitySafe(city);
		return res.status(200).json(hotels);
	} catch (error) {
		return handlePrismaError(res, error);
	}
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
	console.log(`Hotel booking API listening on port ${port}`);
	console.log(`Swagger docs available at http://localhost:${port}/api/docs`);
});
