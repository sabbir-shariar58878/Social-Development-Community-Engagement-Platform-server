
import express from 'express';
import { MongoClient, ObjectId } from 'mongodb';
import 'dotenv/config';
import cors from 'cors';

const app = express();
const PORT = process.env.PORT || 8000;

// ==============================
// Middleware
// ==============================

const allowedOrigins = [
  process.env.CLIENT_BASE_URL,
  'http://localhost:3000',
].filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

app.use(express.json());

// ==============================
// MongoDB Connection
// ==============================

if (!process.env.MONGODB_URI) {
  throw new Error('MONGODB_URI is not configured');
}

const client = new MongoClient(process.env.MONGODB_URI);

const db = client.db('social-development');
const socialEventCollection = db.collection('social-event');

let connectionPromise;

async function connectToMongoDB() {
  if (!connectionPromise) {
    connectionPromise = client.connect()
      .then(() => {
        console.log('MongoDB connected successfully!');
        return client;
      })
      .catch((error) => {
        connectionPromise = null;
        throw error;
      });
  }

  return connectionPromise;
}

// Ensure database connection before API requests
app.use(async (req, res, next) => {
  try {
    await connectToMongoDB();
    next();
  } catch (error) {
    console.error('MongoDB connection error:', error);

    res.status(500).json({
      success: false,
      message: 'Database connection failed',
    });
  }
});

// ==============================
// Helper Functions
// ==============================

const isValidId = (id) => ObjectId.isValid(id);

const getTodayStr = () => {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

// ==============================
// Root Route
// ==============================

app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Social Development server is running!',
  });
});

// ==============================
// Get All Social Events
// ==============================

app.get('/socialEvent', async (req, res) => {
  try {
    const events = await socialEventCollection.find().toArray();

    res.status(200).json(events);
  } catch (error) {
    console.error('Get events error:', error);

    res.status(500).json({
      message: 'Failed to fetch events',
    });
  }
});

// ==============================
// Create Social Event
// ==============================

app.post('/socialEvent', async (req, res) => {
  try {
    const data = req.body;

    const result = await socialEventCollection.insertOne({
      ...data,
      createdAt: new Date().toISOString(),
    });

    res.status(201).json({
      success: true,
      message: 'Event created successfully',
      insertedId: result.insertedId,
    });
  } catch (error) {
    console.error('Create event error:', error);

    res.status(500).json({
      message: 'Failed to create event',
    });
  }
});

// ==============================
// Get Single Event
// ==============================

app.get('/socialEvent/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        message: 'Invalid event ID',
      });
    }

    const event = await socialEventCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!event) {
      return res.status(404).json({
        message: 'Event not found',
      });
    }

    res.status(200).json(event);
  } catch (error) {
    console.error('Get single event error:', error);

    res.status(500).json({
      message: 'Failed to fetch event',
    });
  }
});

// ==============================
// Join / Leave Event
// ==============================

app.patch('/socialEvent/:id/join', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId, name, email, image } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({
        message: 'Invalid event ID',
      });
    }

    if (!email) {
      return res.status(400).json({
        message: 'User email is required',
      });
    }

    const filter = {
      _id: new ObjectId(id),
    };

    const event = await socialEventCollection.findOne(filter);

    if (!event) {
      return res.status(404).json({
        message: 'Event not found',
      });
    }

    if (event.organizerEmail === email) {
      return res.status(403).json({
        message: 'Organizer cannot join their own event',
      });
    }

    const volunteers = Array.isArray(event.volunteers)
      ? event.volunteers
      : [];

    const isAlreadyJoined = volunteers.some(
      (volunteer) => volunteer.email === email
    );

    let updatedVolunteers;
    let action;

    if (isAlreadyJoined) {
      updatedVolunteers = volunteers.filter(
        (volunteer) => volunteer.email !== email
      );

      action = 'left';
    } else {
      const newVolunteer = {
        userId: userId || null,
        name: name || 'Volunteer',
        email,
        image: image || '',
        joinedAt: new Date().toISOString(),
      };

      updatedVolunteers = [...volunteers, newVolunteer];

      action = 'joined';
    }

    await socialEventCollection.updateOne(filter, {
      $set: {
        volunteers: updatedVolunteers,
        volunteersCount: updatedVolunteers.length,
      },
    });

    res.status(200).json({
      success: true,
      action,
      volunteers: updatedVolunteers,
      volunteersCount: updatedVolunteers.length,
    });
  } catch (error) {
    console.error('Join event error:', error);

    res.status(500).json({
      message: 'Failed to update event participation',
    });
  }
});

// ==============================
// Get Joined Events
// ==============================

app.get('/joined-events', async (req, res) => {
  try {
    const { email } = req.query;

    if (!email || typeof email !== 'string') {
      return res.status(400).json({
        message: 'User email is required',
      });
    }

    const joinedEvents = await socialEventCollection
      .find({
        'volunteers.email': email,
      })
      .sort({
        date: 1,
      })
      .toArray();

    joinedEvents.sort(
      (a, b) => new Date(a.date) - new Date(b.date)
    );

    res.status(200).json(joinedEvents);
  } catch (error) {
    console.error('Joined events error:', error);

    res.status(500).json({
      message: 'Failed to fetch joined events',
    });
  }
});

// ==============================
// Get My Events
// ==============================

app.get('/my-events', async (req, res) => {
  try {
    const { email } = req.query;

    if (!email || typeof email !== 'string') {
      return res.status(400).json({
        message: 'User email is required',
      });
    }

    const myEvents = await socialEventCollection
      .find({
        organizerEmail: email,
      })
      .sort({
        _id: -1,
      })
      .toArray();

    res.status(200).json(myEvents);
  } catch (error) {
    console.error('My events error:', error);

    res.status(500).json({
      message: 'Failed to fetch user events',
    });
  }
});

// ==============================
// Update Event
// ==============================

app.patch('/socialEvent/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { _id, ...fieldsToUpdate } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({
        message: 'Invalid event ID',
      });
    }

    const filter = {
      _id: new ObjectId(id),
    };

    const updateDoc = {
      $set: {
        ...fieldsToUpdate,
        updatedAt: new Date().toISOString(),
      },
    };

    const result = await socialEventCollection.updateOne(
      filter,
      updateDoc
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        message: 'Event not found',
      });
    }

    const updatedEvent = await socialEventCollection.findOne(filter);

    res.status(200).json({
      message: 'Event updated successfully',
      event: updatedEvent,
    });
  } catch (error) {
    console.error('Update event error:', error);

    res.status(500).json({
      message: 'Failed to update event',
    });
  }
});

// ==============================
// Delete Event
// ==============================

app.delete('/socialEvent/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        message: 'Invalid event ID',
      });
    }

    const result = await socialEventCollection.deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        message: 'Event not found',
      });
    }

    res.status(200).json({
      message: 'Event deleted successfully',
    });
  } catch (error) {
    console.error('Delete event error:', error);

    res.status(500).json({
      message: 'Failed to delete event',
    });
  }
});

// ==============================
// Upcoming Events
// ==============================

app.get('/api/events/upcoming', async (req, res) => {
  try {
    const todayStr = getTodayStr();
    const todayStart = new Date(`${todayStr}T00:00:00.000Z`);

    const query = {
      $or: [
        { date: { $gte: todayStr } },
        { date: { $gte: todayStart } },
      ],
    };

    const upcomingEvents = await socialEventCollection
      .find(query)
      .sort({ date: 1 })
      .limit(6)
      .toArray();

    res.status(200).json(upcomingEvents);
  } catch (error) {
    console.error('Upcoming events error:', error);

    res.status(500).json({
      message: 'Failed to load upcoming events',
    });
  }
});

// ==============================
// Single Upcoming Event
// ==============================

app.get('/api/events/upcoming-one', async (req, res) => {
  try {
    const todayStr = getTodayStr();
    const todayStart = new Date(`${todayStr}T00:00:00.000Z`);

    const query = {
      $or: [
        { date: { $gte: todayStr } },
        { date: { $gte: todayStart } },
      ],
    };

    const upcomingEvents = await socialEventCollection
      .find(query)
      .sort({ date: 1 })
      .limit(1)
      .toArray();

    res.status(200).json(upcomingEvents);
  } catch (error) {
    console.error('Upcoming event error:', error);

    res.status(500).json({
      message: 'Failed to load upcoming event',
    });
  }
});

// ==============================
// 404 Handler
// ==============================

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'API route not found',
    path: req.originalUrl,
  });
});

// ==============================
// Global Error Handler
// ==============================

app.use((error, req, res, next) => {
  console.error('Server error:', error);

  res.status(500).json({
    success: false,
    message: 'Internal server error',
  });
});

// ==============================
// Local Development Server
// ==============================

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(
      `Social Development server is running on port ${PORT}`
    );
  });
}

// ==============================
// Export for Vercel
// ==============================

export default app;
